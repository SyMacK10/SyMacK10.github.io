#!/usr/bin/env python3
"""Bake the CC0 KayKit models into src/assets: one texture, one mesh buffer, one skeleton.

    git clone https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0
    git clone https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
    git clone https://github.com/KayKit-Game-Assets/KayKit-Prototype-Bits-1.0
    pip install numpy pillow
    python3 tools/bake_assets.py <folder holding the three clones>

glTF is right-handed and Babylon is left-handed, so x is mirrored. Everything ends up in metres,
facing +Z, standing on y = 0.
"""
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src" / "assets"
FPS = 30
CHAR_SCALE = 0.8
CITY_SCALE = 5.0
TILE = 256  # One palette
GRID = (4, 2)  # Palettes across and down the atlas


# ---------------------------------------------------------------- glTF reading


class Gltf:
    TYPES = {5120: "i1", 5121: "u1", 5122: "i2", 5123: "u2", 5125: "u4", 5126: "f4"}
    SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

    def __init__(self, path: Path):
        raw = path.read_bytes()
        if path.suffix == ".glb":
            n = struct.unpack("<I", raw[12:16])[0]
            self.doc = json.loads(raw[20 : 20 + n])
            self.bin = raw[20 + n + 8 :]
        else:
            self.doc = json.loads(raw)
            self.bin = (path.parent / self.doc["buffers"][0]["uri"]).read_bytes()
        self.nodes = self.doc["nodes"]
        self.parent = {c: i for i, n in enumerate(self.nodes) for c in n.get("children", [])}
        self.index = {n["name"]: i for i, n in enumerate(self.nodes)}

    def accessor(self, i):
        a = self.doc["accessors"][i]
        v = self.doc["bufferViews"][a["bufferView"]]
        k = self.SIZES[a["type"]]
        start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(self.bin, self.TYPES[a["componentType"]], a["count"] * k, start).reshape(-1, k)

    def local(self, i):
        n = self.nodes[i]
        return trs(n.get("translation", (0, 0, 0)), n.get("rotation", (0, 0, 0, 1)), n.get("scale", (1, 1, 1)))

    def world(self, i):
        m = self.local(i)
        return self.world(self.parent[i]) @ m if i in self.parent else m

    def mesh(self, node):
        """Position, normal, uv, index, joints, weights of a node's mesh, in mesh space."""
        parts = []
        for p in self.doc["meshes"][self.nodes[node]["mesh"]]["primitives"]:
            a = p["attributes"]
            parts.append(
                Geo(
                    self.accessor(a["POSITION"]).astype("f8"),
                    self.accessor(a["NORMAL"]).astype("f8"),
                    self.accessor(a["TEXCOORD_0"]).astype("f8"),
                    self.accessor(p["indices"]).astype("i8").reshape(-1),
                    self.accessor(a["JOINTS_0"]).astype("i8") if "JOINTS_0" in a else None,
                    self.accessor(a["WEIGHTS_0"]).astype("f8") if "WEIGHTS_0" in a else None,
                )
            )
        return merge(parts)


def trs(t, r, s=(1, 1, 1)):
    x, y, z, w = r
    m = np.eye(4)
    m[:3, :3] = np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    ) * np.array(s)
    m[:3, 3] = t
    return m


def quat(m):
    r = m[:3, :3] / np.linalg.norm(m[:3, :3], axis=0)
    w = math.sqrt(max(0, 1 + r[0, 0] + r[1, 1] + r[2, 2])) / 2
    x = math.sqrt(max(0, 1 + r[0, 0] - r[1, 1] - r[2, 2])) / 2
    y = math.sqrt(max(0, 1 - r[0, 0] + r[1, 1] - r[2, 2])) / 2
    z = math.sqrt(max(0, 1 - r[0, 0] - r[1, 1] + r[2, 2])) / 2
    # The largest component fixes the signs of the others.
    k = int(np.argmax([x, y, z, w]))
    if k == 3:
        q = [r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1], 4 * w * w]
    elif k == 0:
        q = [4 * x * x, r[0, 1] + r[1, 0], r[0, 2] + r[2, 0], r[2, 1] - r[1, 2]]
    elif k == 1:
        q = [r[0, 1] + r[1, 0], 4 * y * y, r[1, 2] + r[2, 1], r[0, 2] - r[2, 0]]
    else:
        q = [r[0, 2] + r[2, 0], r[1, 2] + r[2, 1], 4 * z * z, r[1, 0] - r[0, 1]]
    return np.array(q) / np.linalg.norm(q)


# ---------------------------------------------------------------- geometry


class Geo:
    def __init__(self, pos, nor, uv, idx, joints=None, weights=None):
        self.pos, self.nor, self.uv, self.idx, self.joints, self.weights = pos, nor, uv, idx, joints, weights

    def transform(self, m):
        self.pos = self.pos @ m[:3, :3].T + m[:3, 3]
        n = self.nor @ np.linalg.inv(m[:3, :3])
        self.nor = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        return self

    def rigid(self, bone):
        n = len(self.pos)
        self.joints = np.zeros((n, 4), "i8")
        self.joints[:, 0] = bone
        self.weights = np.zeros((n, 4))
        self.weights[:, 0] = 1
        return self

    def on_tile(self, tile):
        """Move palette UVs into this palette's place in the atlas."""
        col, row = tile % GRID[0], tile // GRID[0]
        self.uv = (np.clip(self.uv, 0.002, 0.998) + [col, row]) / GRID
        return self


def merge(parts):
    if len(parts) == 1:
        return parts[0]
    offset, idx = 0, []
    for p in parts:
        idx.append(p.idx + offset)
        offset += len(p.pos)
    cat = lambda k: None if getattr(parts[0], k) is None else np.concatenate([getattr(p, k) for p in parts])
    return Geo(cat("pos"), cat("nor"), cat("uv"), np.concatenate(idx), cat("joints"), cat("weights"))


SWATCH_TILE = 6


def swatch(name):
    i = list(SWATCH_COLORS).index(name)
    return np.array([(i % 8 + 0.5) / 8, (i // 8 + 0.5) / 8])


SWATCH_COLORS = {
    "white": "#eef1f4", "light": "#c9d0d8", "grey": "#8b939d", "dark": "#3a3f48", "black": "#1c1f25",
    "red": "#d8322f", "deepred": "#8e1c22", "glass": "#7fb4d6",
    "eye": "#ff3b30", "amber": "#ffb02e", "yellow": "#f5c431", "blue": "#2f6fb0", "green": "#4f8a4c",
    "wood": "#a9764a", "darkwood": "#74502f", "cream": "#ead9b8",
    "steel": "#a7b2bd", "orange": "#e8772e", "teal": "#2a8c8a", "cyan": "#56e0ff",
    "rust": "#b4593a", "navy": "#2c4763", "tile": "#dbe4e6", "violet": "#a56bff",
}


def hull(rings, color, smooth=False):
    """A solid skinned over stacked rings of equal point count: boxes, tapers, cylinders."""
    pos, nor, idx = [], [], []

    def face(points):
        a, b, c = points[0], points[1], points[2]
        n = np.cross(b - a, c - a)
        n = n / np.linalg.norm(n)
        start = len(pos)
        for p in points:
            pos.append(p)
            nor.append(n)
        for k in range(1, len(points) - 1):
            idx.extend((start, start + k, start + k + 1))

    rings = [np.array(r, "f8") for r in rings]
    n = len(rings[0])
    for low, high in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            face([low[j], high[j], high[i], low[i]])
    face(list(rings[0][::-1]))
    face(list(rings[-1]))
    pos, nor = np.array(pos), np.array(nor)
    if smooth:
        centre = pos.mean(axis=0)
        nor = pos - centre
        nor /= np.linalg.norm(nor, axis=1, keepdims=True)
    return Geo(pos, nor, np.tile(swatch(color), (len(pos), 1)), np.array(idx, "i8"))


def box(size, at, color, taper=1.0, rot=None):
    """`taper` scales the top face. `rot` is degrees about x, y, z."""
    w, h, d = (v / 2 for v in size)
    ring = lambda y, k: [(-w * k, y, -d * k), (-w * k, y, d * k), (w * k, y, d * k), (w * k, y, -d * k)]
    return place(hull([ring(-h, 1), ring(h, taper)], color), at, rot)


def cyl(radius, height, at, color, sides=10, top=None, rot=None):
    top = radius if top is None else top
    ring = lambda y, r: [
        (r * math.cos(-2 * math.pi * i / sides), y, r * math.sin(-2 * math.pi * i / sides)) for i in range(sides)
    ]
    return place(hull([ring(-height / 2, radius), ring(height / 2, top)], color), at, rot)


def place(geo, at, rot):
    m = np.eye(4)
    if rot:
        for axis, deg in enumerate(rot):
            c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
            r = np.eye(4)
            i, j = [(1, 2), (2, 0), (0, 1)][axis]
            r[i, i] = r[j, j] = c
            r[i, j], r[j, i] = -s, s
            m = r @ m
    m[:3, 3] = at
    return geo.transform(m)


# ---------------------------------------------------------------- palettes


def recolor(image, cells):
    """Repaint palette cells, keeping each one's gradient and trim. Cells are (column, row)."""
    a = np.asarray(image.convert("RGB")).astype("f8").copy()
    cw, ch = a.shape[1] // 8, a.shape[0] // 4
    for (col, row), (light, dark) in cells.items():
        part = a[row * ch : (row + 1) * ch, col * cw : (col + 1) * cw]
        lum = part.mean(axis=2)
        t = ((lum - lum.min()) / max(1, lum.max() - lum.min()))[..., None]
        part[:] = rgb(dark) * (1 - t) + rgb(light) * t
    return Image.fromarray(a.astype("u1"))


def rgb(h):
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], "f8")


WHITE, STEEL, CHARCOAL, BLACK = ("#f4f6f8", "#aeb9c6"), ("#9aa4b0", "#5d6774"), ("#4a505b", "#262a32"), ("#30343c", "#15171b")
RED = ("#e8443c", "#97202a")

HERO = {
    (0, 1): ("#2d6f86", "#1b3f57"), (1, 1): ("#3fa3ad", "#22667d"),  # Hoodie
    (5, 0): ("#e9edf0", "#aab4bd"), (6, 0): ("#f0a23c", "#c5661e"), (5, 2): ("#e9edf0", "#aab4bd"),
    (3, 0): CHARCOAL, (7, 1): ("#56617a", "#303850"), (3, 2): ("#4b5876", "#2a3350"), (1, 0): ("#5b3a29", "#2e1d16"),
}
AGENT = {
    (0, 1): WHITE, (2, 2): RED, (5, 0): RED, (3, 0): STEEL, (4, 0): CHARCOAL, (7, 2): CHARCOAL, (7, 1): CHARCOAL,
    (3, 2): CHARCOAL, (1, 1): BLACK, (0, 2): WHITE, (1, 0): ("#3d342f", "#1d1815"),
}
RIOT = {
    (3, 0): WHITE, (7, 0): CHARCOAL, (6, 0): RED, (4, 0): CHARCOAL, (7, 1): CHARCOAL, (2, 1): STEEL, (1, 1): WHITE,
    (0, 1): RED,
}
CAPTAIN = {
    (3, 0): RED, (7, 0): BLACK, (6, 0): ("#f6d264", "#b98722"), (4, 0): BLACK, (7, 1): BLACK, (2, 1): WHITE,
    (1, 1): RED, (0, 1): WHITE,
}


# ---------------------------------------------------------------- what to bake

CITY = {
    "bench": "bench", "crate": "box_A", "carton": "box_B", "dumpster": "dumpster", "hydrant": "firehydrant",
    "streetlight": "streetlight", "trafficlight": "trafficlight_A", "bush": "bush", "trash": "trash_A",
    "car_sedan": "car_sedan", "car_hatchback": "car_hatchback", "car_taxi": "car_taxi", "car_police": "car_police",
    "watertower": "watertower",
    **{f"building_{c.lower()}": f"building_{c}_withoutBase" for c in "ABCDEFGH"},
}
PROTO = {"barrel": "Barrel_A", "pallet": "Pallet_Large", "table": "table_medium"}

BONES = [
    "hips", "spine", "chest", "head",
    "upperarm.l", "lowerarm.l", "wrist.l", "hand.l", "handslot.l",
    "upperarm.r", "lowerarm.r", "wrist.r", "hand.r", "handslot.r",
    "upperleg.l", "lowerleg.l", "foot.l", "toes.l",
    "upperleg.r", "lowerleg.r", "foot.r", "toes.r",
]

CLIPS = {
    "idle": "Idle", "run": "Running_A", "strafeLeft": "Running_Strafe_Left", "strafeRight": "Running_Strafe_Right",
    "back": "Walking_Backwards", "walk": "Walking_A", "air": "Jump_Idle",
    "dodgeForward": "Dodge_Forward", "dodgeBack": "Dodge_Backward", "dodgeLeft": "Dodge_Left", "dodgeRight": "Dodge_Right",
    "carry": "Spellcast_Raise", "cast": "Spellcast_Shoot", "aim": "1H_Ranged_Aiming", "shoot": "1H_Ranged_Shoot",
    "block": "Blocking", "blockHit": "Block_Hit", "bash": "Block_Attack", "hit": "Hit_A", "standUp": "Lie_StandUp",
    "slam": "2H_Melee_Attack_Chop", "cheer": "Cheer",
}


def own_models():
    """Agency hardware that no free pack has."""
    drone = [cyl(0.34, 0.2, (0, 0, 0), "white", 8), cyl(0.24, 0.12, (0, 0.15, 0), "red", 8, 0.14)]
    drone += [cyl(0.2, 0.16, (0, -0.16, 0), "dark", 8, 0.26), box((0.2, 0.12, 0.1), (0, 0, 0.33), "eye")]
    for sx in (-1, 1):
        for sz in (-1, 1):
            drone.append(box((0.07, 0.06, 0.42), (sx * 0.33, 0.02, sz * 0.33), "dark", 1, (0, 45 * sx * sz, 0)))
            drone.append(cyl(0.21, 0.035, (sx * 0.46, 0.1, sz * 0.46), "light", 10))
            drone.append(cyl(0.05, 0.12, (sx * 0.46, 0.05, sz * 0.46), "red", 6))

    riot_shield = [
        box((0.95, 1.3, 0.07), (0, 0, 0), "white"), box((0.95, 0.16, 0.09), (0, -0.2, 0), "red"),
        box((0.62, 0.24, 0.09), (0, 0.38, 0), "glass"), box((1.03, 0.08, 0.1), (0, 0.66, 0), "dark"),
        box((1.03, 0.08, 0.1), (0, -0.66, 0), "dark"), box((0.4, 0.07, 0.1), (0, 0, -0.08), "dark"),
    ]
    captain_shield = [
        box((1.6, 2.1, 0.12), (0, 0, 0), "red"), box((0.34, 1.6, 0.16), (0, -0.05, 0), "white"),
        box((1.2, 0.34, 0.16), (0, 0.2, 0), "white"), box((0.9, 0.2, 0.17), (0, 0.72, 0), "glass"),
        box((1.7, 0.12, 0.18), (0, 1.05, 0), "dark"), box((1.7, 0.12, 0.18), (0, -1.05, 0), "dark"),
        box((0.12, 2.1, 0.18), (-0.82, 0, 0), "dark"), box((0.12, 2.1, 0.18), (0.82, 0, 0), "dark"),
    ]
    lock = [
        cyl(0.62, 0.3, (0, 0, 0), "dark", 8, rot=(90, 0, 0)), cyl(0.46, 0.42, (0, 0, 0), "eye", 8, 0.36, (90, 0, 0)),
        box((1.5, 0.18, 0.2), (0, 0, 0.02), "white", 1, (0, 0, 45)), box((1.5, 0.18, 0.2), (0, 0, 0.02), "white", 1, (0, 0, -45)),
    ]
    barrier = [
        box((2.0, 0.5, 0.5), (0, -0.2, 0), "white", 0.8), box((1.8, 0.4, 0.22), (0, 0.22, 0), "red"),
        box((0.5, 0.41, 0.23), (-0.45, 0.22, 0), "white"), box((0.5, 0.41, 0.23), (0.45, 0.22, 0), "white"),
    ]
    planter = [
        box((2.4, 0.7, 1.2), (0, -0.25, 0), "light", 0.94), box((2.1, 0.1, 0.95), (0, 0.12, 0), "darkwood"),
        *[cyl(0.42, 0.5, (x, 0.34, 0), "green", 7, 0.18) for x in (-0.65, 0, 0.65)],
    ]
    fuel = [cyl(0.36, 1.0, (0, 0, 0), "red", 10), cyl(0.38, 0.07, (0, 0.2, 0), "deepred", 10),
            cyl(0.38, 0.07, (0, -0.2, 0), "deepred", 10), cyl(0.3, 0.06, (0, 0.52, 0), "dark", 10),
            box((0.3, 0.3, 0.06), (0, 0, 0.35), "yellow", 1, (0, 0, 45))]
    awning = [box((3.2, 0.12, 2.2), (0, 0.95, 0), "red", 0.9)]
    awning += [box((0.4, 0.14, 2.22), (x, 0.95, 0), "white", 0.92) for x in (-1.1, -0.3, 0.5, 1.2)]
    awning += [box((0.1, 1.9, 0.1), (sx * 1.45, 0, sz * 0.95), "wood") for sx in (-1, 1) for sz in (-1, 1)]
    tree = [cyl(0.2, 1.7, (0, 0.85, 0), "darkwood", 7, 0.13), cyl(1.35, 1.5, (0, 2.2, 0), "green", 8, 0.95),
            cyl(1.0, 1.3, (0, 3.4, 0), "green", 8, 0.3)]
    column = [box((1.5, 0.4, 1.5), (0, 0.2, 0), "light"), cyl(0.55, 5, (0, 2.9, 0), "cream", 10, 0.48),
              box((1.4, 0.4, 1.4), (0, 5.6, 0), "light")]
    cabin = [box((6, 2.6, 2.5), (0, 0, 0), "yellow"), box((6.1, 0.15, 2.6), (0, 1.3, 0), "dark"),
             box((1.2, 1.0, 2.56), (-1.6, 0.2, 0), "glass"), box((1.0, 1.9, 2.56), (1.8, -0.3, 0), "dark")]
    bus = [box((2.7, 2.5, 10), (0, 0, 0), "white"), box((2.74, 0.35, 10.04), (0, -0.5, 0), "red"),
           box((2.74, 0.8, 9.2), (0, 0.45, 0), "glass"), box((2.3, 1.0, 10.06), (0, 0.4, 0), "glass"),
           box((2.5, 0.2, 9.4), (0, 1.33, 0), "light")]
    bus += [cyl(0.5, 0.35, (sx * 1.25, -1.2, z), "black", 10, rot=(0, 0, 90)) for sx in (-1, 1) for z in (-3.2, 3.2)]

    # Districts 2 to 4
    train = [box((3.0, 3.1, 19.6), (0, 0.25, 0), "white", 0.96), box((3.04, 0.45, 19.64), (0, -0.55, 0), "red"),
             box((3.02, 0.95, 17.6), (0, 0.65, 0), "glass"), box((2.4, 1.1, 19.7), (0, 0.6, 0), "glass"),
             box((2.6, 0.5, 18.6), (0, -1.5, 0), "dark"), box((2.4, 0.25, 18), (0, 1.9, 0), "grey")]
    train += [box((0.5, 0.25, 0.1), (sx * 0.9, -0.95, sz * 9.86), "yellow") for sx in (-1, 1) for sz in (-1, 1)]
    train += [box((0.12, 2.1, 0.05), (0, 0, 0), "dark").transform(trs((sx * 1.5, 0.1, z), (0, 0, 0, 1))) for sx in (-1, 1) for z in (-6, 0, 6)]

    def container(main, trim):
        parts = [box((2.44, 2.5, 6.0), (0, 0, 0), main), box((2.5, 0.16, 6.06), (0, 1.22, 0), trim), box((2.5, 0.16, 6.06), (0, -1.22, 0), trim)]
        parts += [box((2.52, 2.3, 0.14), (0, 0, z), trim) for z in np.linspace(-2.9, 2.9, 9)]
        parts += [box((0.07, 2.1, 0.07), (x, 0, 3.05), "light") for x in (-0.7, -0.25, 0.25, 0.7)]
        return parts

    container_red = container("red", "deepred")
    container_blue = container("blue", "navy")
    container_rust = container("rust", "deepred")
    hook = [box((0.9, 0.5, 0.9), (0, 0.1, 0), "yellow"), cyl(0.5, 0.35, (0, -0.35, 0), "eye", 8), box((1.1, 0.12, 1.1), (0, 0.4, 0), "dark")]
    gantry = [box((0.5, 9, 0.5), (sx * 5.2, 0, sz * 1.6), "yellow") for sx in (-1, 1) for sz in (-1, 1)]
    gantry += [box((0.4, 0.4, 3.6), (sx * 5.2, -1.5, 0), "yellow") for sx in (-1, 1)]
    gantry += [box((11.4, 0.7, 0.6), (0, 4.4, sz * 1.0), "yellow") for sz in (-1, 1)]
    gantry += [box((1.8, 0.8, 2.6), (0, 4.9, 0), "dark"), box((0.12, 0.8, 0.12), (0, 4.1, 0), "black")]
    truck = [box((2.6, 2.6, 6.4), (0, 0.45, -1.3), "white"), box((2.64, 0.3, 6.44), (0, -0.55, -1.3), "red"),
             box((2.5, 2.0, 1.9), (0, 0.1, 3.0), "red", 0.9), box((2.2, 0.8, 1.96), (0, 0.45, 3.02), "glass", 0.92),
             box((2.4, 0.35, 8.6), (0, -1.0, -0.1), "dark")]
    truck += [cyl(0.5, 0.4, (sx * 1.1, -1.25, z), "black", 10, rot=(0, 0, 90)) for sx in (-1, 1) for z in (-3.2, -1.9, 2.9)]
    pillar = [box((1.1, 0.35, 1.1), (0, 0.17, 0), "dark"), box((0.8, 9.2, 0.8), (0, 4.9, 0), "tile"), box((0.86, 0.5, 0.86), (0, 2.6, 0), "red"),
              box((1.5, 0.5, 1.5), (0, 9.4, 0), "grey")]
    kiosk = [box((3.4, 2.3, 2.0), (0, 0, 0), "red"), box((3.5, 0.2, 2.1), (0, 1.2, 0), "white"), box((2.8, 0.9, 2.06), (0, 0.35, 0), "glass"),
             box((3.44, 0.16, 2.04), (0, -0.25, 0), "white"), box((3.44, 0.3, 2.04), (0, -1.0, 0), "dark")]
    turnstile = [box((0.35, 1.0, 1.5), (0, 0, 0), "steel"), box((0.4, 0.12, 1.55), (0, 0.5, 0), "dark"), box((0.9, 0.08, 0.08), (0.5, 0.15, 0), "light"),
                 box((0.2, 0.06, 0.3), (0, 0.58, 0.4), "green")]
    portal = [box((0.8, 5.0, 1.8), (sx * 2.2, 0, 0), "dark") for sx in (-1, 1)]
    portal += [box((5.2, 0.8, 1.8), (0, 2.6, 0), "dark"), box((3.7, 4.8, 1.3), (0, -0.1, 0), "black"),
               cyl(0.22, 0.12, (-2.2, 2.6, 0.95), "eye", 8, rot=(90, 0, 0)), cyl(0.22, 0.12, (2.2, 2.6, 0.95), "eye", 8, rot=(90, 0, 0)),
               cyl(0.22, 0.12, (-2.2, 2.6, -0.95), "eye", 8, rot=(90, 0, 0)), cyl(0.22, 0.12, (2.2, 2.6, -0.95), "eye", 8, rot=(90, 0, 0))]
    ceilinglight = [box((0.5, 0.14, 4.4), (0, 0, 0), "white"), box((0.7, 0.1, 4.6), (0, 0.1, 0), "dark")]
    rubble = [box((0.62, 0.42, 0.5), (0, 0, 0), "grey", 0.7, (8, 25, 0)), box((0.4, 0.34, 0.44), (0.12, 0.1, 0.08), "light", 0.6, (0, 60, 14))]
    boxcar = [box((2.8, 2.7, 11), (0, 0.5, 0), "rust"), box((2.9, 0.18, 11.1), (0, 1.85, 0), "dark"), box((2.86, 2.3, 2.6), (0, 0.4, 0), "deepred"),
              box((2.5, 0.5, 10.6), (0, -1.1, 0), "dark")]
    boxcar += [cyl(0.45, 0.3, (sx * 1.0, -1.4, z), "black", 10, rot=(0, 0, 90)) for sx in (-1, 1) for z in (-4, -2.8, 2.8, 4)]
    tank = [cyl(1.35, 9.2, (0, 0.55, 0), "light", 12, rot=(90, 0, 0)), cyl(1.38, 0.3, (0, 0.55, 2.4), "red", 12, rot=(90, 0, 0)),
            cyl(1.38, 0.3, (0, 0.55, -2.4), "red", 12, rot=(90, 0, 0)), cyl(0.5, 0.5, (0, 2.0, 0), "dark", 8), box((2.3, 0.5, 10), (0, -1.05, 0), "dark")]
    tank += [cyl(0.45, 0.3, (sx * 1.0, -1.35, z), "black", 10, rot=(0, 0, 90)) for sx in (-1, 1) for z in (-3.8, -2.7, 2.7, 3.8)]
    floodlight = [cyl(0.14, 9, (0, 4.5, 0), "steel", 6), box((2.2, 0.9, 0.3), (0, 9.2, 0.1), "dark"), box((2.0, 0.7, 0.1), (0, 9.2, 0.3), "cream")]
    tower = [box((2.2, 34, 2.2), (0, 17, 0), "red", 0.75), box((2.7, 2.5, 2.7), (0, 1.25, 0), "grey"), box((2.2, 0.8, 2.2), (0, 20, 0), "deepred")]
    crossbeam = [box((26, 1.6, 1.6), (0, 0, 0), "red"), box((26, 0.3, 1.8), (0, 0.9, 0), "deepred")]
    cable = [cyl(0.16, 1, (0, 0, 0), "red", 6)]
    railing = [box((0.14, 1.0, 0.14), (0, 0, z), "red") for z in (-1.9, 0, 1.9)]
    railing += [box((0.12, 0.12, 4.0), (0, 0.5, 0), "red"), box((0.08, 0.08, 4.0), (0, 0.05, 0), "light")]
    sandbags = [box((0.7, 0.3, 0.42), (x, y, 0), "cream", 0.85) for y, xs in ((-0.32, (-0.75, 0, 0.75)), (0.0, (-0.38, 0.38)), (0.3, (0,))) for x in xs]

    warden_body = [
        box((2.6, 1.9, 2.0), (0, 0, 0), "white", 0.82), box((2.0, 0.7, 1.7), (0, -1.2, 0), "dark", 1.15),
        box((1.9, 0.5, 0.5), (0, -0.2, 0.95), "red"), box((1.3, 0.8, 1.2), (0, 1.25, 0.2), "white", 0.75),
        box((1.0, 0.22, 0.2), (0, 1.25, 0.76), "eye"), box((0.8, 1.5, 0.8), (0, 0.2, -1.2), "dark", 0.8),
        box((1.0, 0.9, 1.3), (-1.75, 0.55, 0), "red", 0.8), box((1.0, 0.9, 1.3), (1.75, 0.55, 0), "red", 0.8),
    ]
    warden_gun = [cyl(0.36, 1.6, (0, 0, 0.5), "dark", 8, rot=(90, 0, 0)), cyl(0.24, 1.2, (0, 0, 1.7), "steel", 8, rot=(90, 0, 0)),
                  cyl(0.3, 0.2, (0, 0, 2.3), "red", 8, rot=(90, 0, 0)), box((0.8, 0.8, 0.9), (0, 0.1, -0.2), "white", 0.85)]
    # Limbs hang down from their joint, so code only has to rotate them.
    warden_thigh = [box((0.8, 2.0, 0.9), (0, -0.95, 0), "white", 1.2), cyl(0.5, 0.95, (0, 0, 0), "dark", 8, rot=(0, 0, 90))]
    warden_shin = [box((0.7, 2.0, 0.8), (0, -0.95, 0), "white", 1.1), cyl(0.42, 0.85, (0, 0, 0), "red", 8, rot=(0, 0, 90)),
                   box((1.2, 0.45, 1.9), (0, -2.0, 0.2), "dark", 0.75)]
    return locals_without(locals())


def locals_without(d):
    return {k: merge(v) for k, v in d.items() if isinstance(v, list)}


def gun(big=False):
    k = 1.5 if big else 1
    parts = [box((0.1 * k, 0.16 * k, 0.62 * k), (0, 0.08, 0.32 * k), "dark"), box((0.12 * k, 0.07 * k, 0.4 * k), (0, 0.17 * k, 0.25 * k), "white"),
             box((0.09 * k, 0.26 * k, 0.12 * k), (0, -0.06 * k, 0.05), "black"), box((0.07 * k, 0.07 * k, 0.12 * k), (0, 0.09, 0.66 * k), "eye")]
    return merge(parts)


# ---------------------------------------------------------------- baking


class Pack:
    def __init__(self):
        self.blob = bytearray()
        self.meshes = {}

    def add(self, array, dtype):
        while len(self.blob) % 4:
            self.blob.append(0)
        at = len(self.blob)
        self.blob += np.ascontiguousarray(array, dtype).tobytes()
        return at

    def mesh(self, name, geo, centre=True):
        """Mirror into left-handed space and store. Static models are centred on their base."""
        pos = geo.pos * [-1, 1, 1]
        nor = geo.nor * [-1, 1, 1]
        idx = geo.idx.reshape(-1)
        low, high = pos.min(axis=0), pos.max(axis=0)
        if geo.joints is None and centre:
            pos = pos - (low + high) / 2
        entry = {
            "vertices": len(pos), "indices": len(idx), "size": [round(float(v), 4) for v in high - low],
            "position": self.add(pos, "<f4"), "normal": self.add(np.round(nor * 127), "i1"),
            "uv": self.add(np.round(np.clip(geo.uv, 0, 1) * 65535), "<u2"), "index": self.add(idx, "<u2"),
        }
        if geo.joints is not None:
            w = np.round(geo.weights / geo.weights.sum(axis=1, keepdims=True) * 255)
            entry["joints"] = self.add(geo.joints, "u1")
            entry["weights"] = self.add(w, "u1")
        self.meshes[name] = entry


def static(path, scale, tile):
    g = Gltf(path)
    parts = [g.mesh(i).transform(g.world(i)) for i, n in enumerate(g.nodes) if "mesh" in n]
    m = np.eye(4)
    m[:3, :3] *= scale
    return merge(parts).transform(m).on_tile(tile)


def mirror_q(q):
    return np.array([q[0], -q[1], -q[2], q[3]])


def mirror_t(t):
    return np.array([-t[0], t[1], t[2]]) * CHAR_SCALE


def main(root: Path):
    find = lambda name: next(p for p in root.rglob(name) if ".git" not in p.parts)
    city = find("citybits_texture.png")
    chars = find("Knight.glb").parent
    city_dir, proto_dir = find("bench.gltf").parent, find("Dummy_Base.gltf").parent

    # Atlas
    shrink = lambda im: im.convert("RGB").resize((TILE, TILE), Image.BOX)
    tex = lambda n: Image.open(chars / f"{n}_texture.png")
    swatches = Image.new("RGB", (TILE, TILE))
    for i, color in enumerate(SWATCH_COLORS.values()):
        c = tuple(int(v) for v in rgb(color))
        swatches.paste(c, (i % 8 * 32, i // 8 * 32, i % 8 * 32 + 32, i // 8 * 32 + 32))
    tiles = [
        shrink(Image.open(city)), shrink(Image.open(proto_dir / "prototypebits_texture.png")),
        shrink(recolor(tex("rogue"), HERO)), shrink(recolor(tex("mage"), AGENT)),
        shrink(recolor(tex("knight"), RIOT)), shrink(recolor(tex("knight"), CAPTAIN)), swatches,
    ]
    atlas = Image.new("RGB", (TILE * GRID[0], TILE * GRID[1]))
    for i, t in enumerate(tiles):
        atlas.paste(t, (i % GRID[0] * TILE, i // GRID[0] * TILE))
    OUT.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT / "atlas.png", optimize=True)

    pack = Pack()
    for name, file in CITY.items():
        pack.mesh(name, static(city_dir / f"{file}.gltf", CITY_SCALE, 0))
    for name, file in PROTO.items():
        pack.mesh(name, static(proto_dir / f"{file}.gltf", CHAR_SCALE, 1))
    for name, geo in own_models().items():
        pack.mesh(name, geo.on_tile(SWATCH_TILE), centre=False)

    # Skeleton, from the bind pose
    rig = Gltf(chars / "Rogue_Hooded.glb")
    skin = rig.doc["skins"][0]
    ibm = rig.accessor(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    bind = {rig.nodes[n]["name"]: np.linalg.inv(ibm[k]) for k, n in enumerate(skin["joints"])}
    skeleton = []
    for b in BONES:
        p = rig.nodes[rig.parent[rig.index[b]]]["name"]
        local = (np.linalg.inv(bind[p]) @ bind[b]) if p in BONES else bind[b]
        skeleton.append({
            "name": b, "parent": BONES.index(p) if p in BONES else -1,
            "position": [round(float(v), 5) for v in mirror_t(local[:3, 3])],
            "rotation": [round(float(v), 6) for v in mirror_q(quat(local))],
        })

    def character(name, file, parts, tile, extras=()):
        g = Gltf(chars / file)
        joints = [g.nodes[n]["name"] for n in g.doc["skins"][0]["joints"]]
        remap = np.array([BONES.index(j) if j in BONES else 0 for j in joints])
        geos = []
        for part in parts:
            node = g.index[part]
            geo = g.mesh(node)
            if geo.joints is not None:
                geo.joints = np.where(geo.weights > 0, remap[geo.joints], 0)
            else:
                bone = g.nodes[g.parent[node]]["name"]
                geo.transform(bind[bone] @ g.local(node)).rigid(BONES.index(bone))
            geos.append(geo.on_tile(tile))
        for bone, geo, m in extras:
            geos.append(geo.transform(bind[bone] @ m).rigid(BONES.index(bone)).on_tile(SWATCH_TILE))
        scale = np.eye(4)
        scale[:3, :3] *= CHAR_SCALE
        pack.mesh(name, merge(geos).transform(scale))

    grip = rig.local(rig.index["1H_Crossbow"])
    body = lambda who, *rest: [f"{who}_{p}" for p in ("ArmLeft", "ArmRight", "Body", "LegLeft", "LegRight", *rest)]
    at_head = lambda y, z: trs((0, y, z), (0, 0, 0, 1))
    character("hero", "Rogue_Hooded.glb", body("Rogue", "Head_Hooded"), 2)
    shades = merge([box((0.74, 0.17, 0.1), (0, 0, 0), "black"), box((0.8, 0.05, 0.12), (0, 0.09, 0), "red")])
    character("agent", "Mage.glb", body("Mage", "Head"), 3, [("handslot.r", gun(), grip), ("head", shades, at_head(0.44, 0.47))])
    character("riot", "Knight.glb", body("Knight", "Head", "Helmet"), 4)
    character("captain", "Knight.glb", body("Knight", "Head", "Helmet", "Cape"), 5, [("handslot.r", gun(True), grip)])

    # Clips: rotation per bone plus where the hips are
    clips = {}
    for name, source in CLIPS.items():
        anim = next(a for a in rig.doc["animations"] if a["name"] == source)
        tracks = {}
        for c in anim["channels"]:
            s = anim["samplers"][c["sampler"]]
            tracks[rig.nodes[c["target"]["node"]]["name"], c["target"]["path"]] = (
                rig.accessor(s["input"])[:, 0], rig.accessor(s["output"]).astype("f8"))
        length = max(float(t[-1]) for t, _ in tracks.values())
        frames = max(1, round(length * FPS)) + 1
        rot = np.zeros((frames, len(BONES), 4))
        hips = np.zeros((frames, 3))
        for f in range(frames):
            t = f / FPS
            root = np.eye(4)
            if ("root", "rotation") in tracks:
                root = trs(sample(tracks["root", "translation"], t), sample(tracks["root", "rotation"], t, True))
            for k, b in enumerate(BONES):
                q = sample(tracks[b, "rotation"], t, True) if (b, "rotation") in tracks else quat(rig.local(rig.index[b]))
                if b == "hips":
                    m = root @ trs(sample(tracks[b, "translation"], t), q)
                    q, hips[f] = quat(m), mirror_t(m[:3, 3])
                q = mirror_q(q)
                if f and np.dot(q, rot[f - 1, k]) < 0:
                    q = -q
                rot[f, k] = q
        clips[name] = {
            "frames": frames, "rotation": pack.add(np.round(rot * 32767), "<i2"), "hips": pack.add(hips, "<f4"),
        }

    manifest = {"fps": FPS, "meshes": pack.meshes, "skeleton": skeleton, "clips": clips,
                "swatches": {n: [round(float(v), 5) for v in (swatch(n) + [SWATCH_TILE % 4, SWATCH_TILE // 4]) / GRID] for n in SWATCH_COLORS}}
    (OUT / "pack.json").write_text(json.dumps(manifest, separators=(",", ":")))
    (OUT / "pack.bin").write_bytes(pack.blob)
    print(f"{len(pack.meshes)} meshes, {len(clips)} clips, {len(pack.blob) // 1024} KB")


def sample(track, t, rotation=False):
    times, values = track
    i = int(np.clip(np.searchsorted(times, t) - 1, 0, max(0, len(times) - 2)))
    if len(times) == 1:
        return values[0]
    k = float(np.clip((t - times[i]) / (times[i + 1] - times[i]), 0, 1))
    a, b = values[i], values[i + 1]
    if rotation and np.dot(a, b) < 0:
        b = -b
    v = a * (1 - k) + b * k
    return v / np.linalg.norm(v) if rotation else v


if __name__ == "__main__":
    main(Path(sys.argv[1]))

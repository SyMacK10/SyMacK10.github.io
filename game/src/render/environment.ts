import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { SphericalHarmonics, SphericalPolynomial } from '@babylonjs/core/Maths/sphericalPolynomial';
import { ToHalfFloat } from '@babylonjs/core/Misc/halfFloat';
import type { Scene } from '@babylonjs/core/scene';

/** What a shiny thing in the middle of the street would see around it. Colours are linear light, not screen colours. */
export interface Surroundings {
  haze: Color3;
  zenith: Color3;
  ground: Color3;
  /** Rows of walls left and right, `height` tall for every metre they are away. */
  walls?: { color: Color3; height: number };
  /** Towers left and right instead, of uneven height: how far away they stand, and how tall the lowest and the tallest are. */
  towers?: { color: Color3; away: number; low: number; high: number };
  /** Lamps in a ceiling that lies on top of the walls. */
  lamps?: { color: Color3; ceiling: Color3 };
  /** Where the sun is, for the glow around it. The sun itself is a light of its own. */
  sun: Vector3;
  glow: Color3;
}

/** Two rows of tubes, as shares of the ceiling's height: how far to the side, how wide, how long, how often. */
const TUBE = { side: 0.34, wide: 0.07, long: 0.8, every: 1.6 };

const between = new Color3();

/** Every so many metres another tower stands, with a tone of its own and lighter and darker floors. */
const PLOT = 21;
const dice = (i: number) => Math.abs(Math.sin(i * 127.1 + 31.7) * 43758.5453) % 1;

function behindTower({ color, away, low, high }: NonNullable<Surroundings['towers']>, x: number, y: number, z: number): boolean {
  const t = away / Math.max(1e-3, Math.abs(x));
  const plot = Math.floor((z * t) / PLOT) + (x > 0 ? 500 : 0);
  const at = y * t;
  if (at > low + (high - low) * dice(plot)) return false;
  // The lower, the less of the sky it sees.
  const tone = (0.55 + 0.9 * dice(plot + 77)) * (0.45 + 0.55 * Math.min(1, at / 60));
  const floor = Math.floor(at / 4) % 2 ? 1.12 : 0.88;
  between.set(color.r * tone * floor, color.g * tone * floor, color.b * tone * floor);
  return true;
}

/** The light that arrives from one direction. */
export function radiance(s: Surroundings, x: number, y: number, z: number, out: number[]): void {
  const side = Math.abs(x);
  let c: Color3;
  let glow = 0;
  if (y < 0) {
    c = s.ground;
  } else if (s.towers && behindTower(s.towers, x, y, z)) {
    c = between;
  } else if (s.walls && y < s.walls.height * side) {
    c = s.walls.color;
  } else if (s.lamps) {
    const along = Math.abs(z / y / TUBE.every) % 1;
    const lit = Math.abs(side / y - TUBE.side) < TUBE.wide && along * TUBE.every < TUBE.long;
    c = lit ? s.lamps.color : s.lamps.ceiling;
  } else {
    const up = Math.min(1, Math.max(0, y - 0.04) * 1.8);
    Color3.LerpToRef(s.haze, s.zenith, up, between);
    c = between;
    glow = Math.max(0, x * s.sun.x + y * s.sun.y + z * s.sun.z) ** 24;
  }
  out[0] = c.r + s.glow.r * glow;
  out[1] = c.g + s.glow.g * glow;
  out[2] = c.b + s.glow.b * glow;
}

const SIZE = 64;
/** The picture that the blurred ones are made from. */
const SOURCE = 2;
/** Babylon picks a picture by roughness with this factor; it must match when they are blurred. */
const LOD_SCALE = 0.8;

/** Direction through the middle of a pixel, in the order the graphics card keeps the six faces. Not of unit length. */
export function towards(face: number, u: number, v: number): [number, number, number] {
  switch (face) {
    case 0:
      return [1, -v, -u];
    case 1:
      return [-1, -v, u];
    case 2:
      return [u, 1, v];
    case 3:
      return [u, -1, -v];
    case 4:
      return [u, -v, 1];
    default:
      return [-u, -v, -1];
  }
}

type Cube = Float32Array[];

function paint(s: Surroundings): Cube {
  const out = [0, 0, 0];
  return Array.from({ length: 6 }, (_, face) => {
    const pixels = new Float32Array(SIZE * SIZE * 4).fill(1);
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const sum = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const u = ((i + 0.25 + (k & 1) * 0.5) / SIZE) * 2 - 1;
          const v = ((j + 0.25 + (k >> 1) * 0.5) / SIZE) * 2 - 1;
          const [x, y, z] = towards(face, u, v);
          const length = Math.hypot(x, y, z);
          radiance(s, x / length, y / length, z / length, out);
          for (let c = 0; c < 3; c++) sum[c] += out[c] / 4;
        }
        pixels.set(sum, (j * SIZE + i) * 4);
      }
    }
    return pixels;
  });
}

function halve(cube: Cube, size: number): Cube {
  const half = size / 2;
  return cube.map((face) => {
    const out = new Float32Array(half * half * 4);
    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        for (let c = 0; c < 4; c++) {
          const at = (y * 2 * size + x * 2) * 4 + c;
          out[(y * half + x) * 4 + c] = (face[at] + face[at + 4] + face[at + size * 4] + face[at + size * 4 + 4]) / 4;
        }
      }
    }
    return out;
  });
}

/** Every pixel of a cube as a lamp: direction, share of the sphere, colour. */
function lampsOf(cube: Cube, size: number): Float32Array {
  const out = new Float32Array(6 * size * size * 7);
  let n = 0;
  cube.forEach((face, f) => {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const [x, y, z] = towards(f, ((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1);
        const length = Math.hypot(x, y, z);
        const at = (j * size + i) * 4;
        out.set([x / length, y / length, z / length, 4 / (size * size * length ** 3), face[at], face[at + 1], face[at + 2]], n);
        n += 7;
      }
    }
  });
  return out;
}

/** What a surface this rough reflects: all lamps, weighted by how many of its tiny facets send them back. */
function blur(lamps: Float32Array, size: number, alpha: number): Cube {
  const a2 = alpha * alpha;
  return Array.from({ length: 6 }, (_, face) => {
    const out = new Float32Array(size * size * 4).fill(1);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        let [x, y, z] = towards(face, ((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1);
        const length = Math.hypot(x, y, z);
        x /= length;
        y /= length;
        z /= length;
        let r = 0;
        let g = 0;
        let b = 0;
        let total = 0;
        for (let k = 0; k < lamps.length; k += 7) {
          const facing = x * lamps[k] + y * lamps[k + 1] + z * lamps[k + 2];
          if (facing <= 0) continue;
          const d = ((1 + facing) / 2) * (a2 - 1) + 1;
          const weight = (facing * lamps[k + 3]) / (d * d);
          r += lamps[k + 4] * weight;
          g += lamps[k + 5] * weight;
          b += lamps[k + 6] * weight;
          total += weight;
        }
        out.set([r / total, g / total, b / total], (j * size + i) * 4);
      }
    }
    return out;
  });
}

/** The surroundings from sharp to blurred, each half the size of the one before, and as plain light from all sides. */
export function photograph(s: Surroundings): { levels: Cube[]; light: SphericalPolynomial } {
  const levels = [paint(s)];
  for (let m = 1; m <= SOURCE; m++) levels.push(halve(levels[m - 1], SIZE >> (m - 1)));
  const lamps = lampsOf(levels[SOURCE], SIZE >> SOURCE);
  const top = Math.log2(SIZE);
  for (let m = SOURCE + 1; m <= top; m++) levels.push(blur(lamps, SIZE >> m, Math.min(1, 2 ** (m / LOD_SCALE - top))));

  const harmonics = new SphericalHarmonics();
  for (let k = 0; k < lamps.length; k += 7) {
    harmonics.addLight(new Vector3(lamps[k], lamps[k + 1], lamps[k + 2]), new Color3(lamps[k + 4], lamps[k + 5], lamps[k + 6]), lamps[k + 3]);
  }
  harmonics.convertIncidentRadianceToIrradiance();
  harmonics.convertIrradianceToLambertianRadiance();
  return { levels, light: SphericalPolynomial.FromHarmonics(harmonics) };
}

export function environmentTexture(scene: Scene, s: Surroundings): RawCubeTexture {
  const { levels, light } = photograph(s);
  const engine = scene.getEngine() as ThinEngine;
  const halves = levels.map((cube) => cube.map((face) => Uint16Array.from(face, ToHalfFloat)));
  const { TEXTUREFORMAT_RGBA: format, TEXTURETYPE_HALF_FLOAT: type } = Constants;
  const texture = new RawCubeTexture(scene, halves[0], SIZE, format, type, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  const fill = () => {
    const inner = texture.getInternalTexture();
    if (!inner) return;
    engine._bindTextureDirectly(engine._gl.TEXTURE_CUBE_MAP, inner, true);
    halves.forEach((faces, level) => faces.forEach((face, i) => engine._uploadDataToTextureDirectly(inner, face, i, level)));
    engine._bindTextureDirectly(engine._gl.TEXTURE_CUBE_MAP, null);
  };
  fill();
  // Babylon brings back only one of the sizes by itself.
  const observer = engine.onContextRestoredObservable.add(fill);
  texture.onDisposeObservable.addOnce(() => engine.onContextRestoredObservable.remove(observer));
  texture.gammaSpace = false;
  texture.lodGenerationScale = LOD_SCALE;
  texture.sphericalPolynomial = light;
  return texture;
}

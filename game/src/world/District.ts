import { draw, type Random } from '../core/random';
import { PROPS, SCENERY, lookup, type BlockDef, type DistrictDef, type DistrictTheme } from '../data';
import { propBounds } from '../entities/createProp';
import type { Pack } from '../assets/Pack';
import type { LevelDef } from './LevelDef';

const GATE_HEIGHT = 6;
export const DOOR = { width: 9, height: 5, thickness: 0.8 };
const LANE = 9;
/** Highest a thrown body can go, and how high the outer walls reach before they turn invisible. */
const SKY = 34;
const TUNNEL = 9.6;

/** One stretch of a district, from its entrance to the gate at its far end. */
export interface Segment {
  block: BlockDef;
  startZ: number;
  gateZ: number;
  locks: number[][];
  boss: boolean;
}

export interface DistrictLayout {
  def: DistrictDef;
  level: LevelDef;
  segments: Segment[];
}

/** The finished blocks, for whatever is added around them. */
interface Site {
  level: LevelDef;
  def: DistrictDef;
  segments: Segment[];
  length: number;
  pack: Pack;
  random: Random;
}

/** What makes one kind of district look different from another. */
const SHELLS: Record<DistrictTheme, { level: Partial<LevelDef>; dress: (site: Site) => void }> = {
  street: { level: {}, dress: dressStreet },
  subway: {
    level: { showWalls: true, wallHeight: TUNNEL, ceiling: TUNNEL, roof: true, floor: 'platform', walls: 'tile' },
    dress: dressSubway,
  },
  yard: { level: { floor: 'gravel' }, dress: dressYard },
  bridge: { level: { floor: 'asphalt' }, dress: dressBridge },
};

/** Lays out one district: a random draw of blocks end to end, then the boss. */
export function layOutDistrict(def: DistrictDef, pack: Pack, random: Random): DistrictLayout {
  const blocks = [...draw(def.blocks, def.blocksPerRun, random), def.boss];
  const length = def.startLength + blocks.length * def.blockLength;
  const w = def.halfWidth;
  const shell = SHELLS[def.theme];
  const level: LevelDef = {
    bounds: { minX: -w, maxX: w, minZ: 0, maxZ: length },
    wallHeight: 8,
    showWalls: false,
    ceiling: SKY,
    playerStart: [0, 0.95, 5],
    boxes: [],
    ramps: [],
    props: [],
    decor: [],
    posts: [],
    paint: [],
    hoists: [],
    deck: def.deck,
    ...shell.level,
  };
  const segments = blocks.map((block, i): Segment => {
    const startZ = def.startLength + i * def.blockLength;
    return {
      block,
      startZ,
      gateZ: startZ + def.blockLength,
      locks: block.locks.map(([x, y]) => [x, y, startZ + def.blockLength - 0.75]),
      boss: block === def.boss,
    };
  });
  for (const s of segments) {
    addBlock(level, s, pack);
    addGate(level, s.gateZ - (s.boss ? 0.5 : 0), def.deck ?? w);
  }
  shell.dress({ level, def, segments, length, pack, random });
  return { def, level, segments };
}

function addBlock(level: LevelDef, { block, startZ }: Segment, pack: Pack): void {
  for (const [pos, size, color] of block.boxes as [number[], number[], string][]) {
    level.boxes.push({ pos: [pos[0], pos[1], pos[2] + startZ], size, color });
  }
  for (const r of block.ramps) level.ramps.push({ ...r, fromZ: r.fromZ + startZ, toZ: r.toZ + startZ });

  for (const [model, x, z, yaw, floor = 0] of block.scenery as [string, number, number, number, number?][]) {
    addScenery(level, pack, model, [x, floor, z + startZ], yaw);
  }
  for (const [type, x, z, yaw, floor = 0] of block.props as [string, number, number, number, number?][]) {
    const { half, center } = propBounds(lookup(PROPS, type, 'prop'));
    level.props.push({ type, pos: [x, floor + half.y - center.y + 0.01, z + startZ], yaw });
  }
  for (const [x, z, yaw] of block.hoists ?? []) level.hoists?.push([x, z + startZ, yaw]);
}

/** A model and whatever about it is solid. */
function addScenery(level: LevelDef, pack: Pack, model: string, [x, floor, z]: number[], yaw: number): void {
  const def = lookup(SCENERY, model, 'scenery');
  level.decor.push({ model, pos: [x, floor - pack.bottom(model), z], yaw });
  const poleX = x + Math.cos(yaw) * (def.poleX ?? 0);
  const poleZ = z - Math.sin(yaw) * (def.poleX ?? 0);
  if (def.solid) addTurnedBox(level, [poleX, floor, poleZ], def.solid, yaw);
  if (def.legs) {
    const [thick, high] = def.legSize ?? [0.12, 1.9];
    for (const sx of [-0.5, 0.5]) {
      for (const sz of [-0.5, 0.5]) {
        const lx = sx * def.legs[0];
        const lz = sz * def.legs[1];
        const px = x + lx * Math.cos(yaw) + lz * Math.sin(yaw);
        const pz = z - lx * Math.sin(yaw) + lz * Math.cos(yaw);
        addTurnedBox(level, [px, floor, pz], [thick, high, thick], 0);
      }
    }
  }
  if (def.post && def.solid) level.posts.push({ x: poleX, z: poleZ, bottom: floor, top: floor + def.solid[1] });
}

/** Marks a collider whose looks come from a model, or which has none. */
export const HIDDEN = '';

function addTurnedBox(level: LevelDef, [x, y, z]: number[], size: number[], yaw: number): void {
  level.boxes.push({ pos: [x, y + size[1] / 2, z], size, color: HIDDEN, yaw });
}

/** `w` is how far the visible part reaches to each side. */
function addGate(level: LevelDef, z: number, w: number): void {
  const side = w - DOOR.width / 2;
  for (const s of [-1, 1]) {
    const x = s * (DOOR.width / 2 + side / 2);
    level.boxes.push({ pos: [x, GATE_HEIGHT / 2, z], size: [side, GATE_HEIGHT, 1], color: 'agency' });
    level.boxes.push({ pos: [x, GATE_HEIGHT + 0.15, z], size: [side, 0.3, 1.3], color: 'red' });
    level.boxes.push({ pos: [s * (DOOR.width / 2 + 0.3), GATE_HEIGHT / 2 + 0.4, z], size: [0.9, GATE_HEIGHT + 0.8, 1.6], color: 'dark' });
    const beyond = level.bounds.maxX - w;
    if (beyond > 0) level.boxes.push({ pos: [s * (w + beyond / 2), level.ceiling / 2 - 8, z], size: [beyond, level.ceiling + 16, 1], color: HIDDEN });
  }
  level.boxes.push({ pos: [0, DOOR.height + 0.6, z], size: [DOOR.width, 1.2, 1.2], color: 'dark' });
  // Nobody hovers or flies over a gate.
  const above = level.ceiling - GATE_HEIGHT;
  level.boxes.push({ pos: [0, GATE_HEIGHT + above / 2, z], size: [w * 2, above, 1], color: level.roof ? 'agency' : HIDDEN });
}

type Paint = (x: number, z: number, sx: number, sz: number, color: string, layer?: number) => void;
const painter = (level: LevelDef): Paint => (x, z, sx, sz, color, layer = 1) =>
  void level.paint.push({ pos: [x, z, layer], size: [sx, sz], color });

function dressStreet({ level, segments, length, def, pack, random }: Site): void {
  const w = def.halfWidth;
  const boss = segments[segments.length - 1];
  const roadEnd = boss.startZ;
  const paint = painter(level);
  addRoad(paint, roadEnd, LANE);
  for (const s of [-1, 1]) paint(s * (LANE + 0.2), roadEnd / 2, 0.4, roadEnd, 'curb', 3);
  // A crossing on the near side of every gate.
  for (const { gateZ, boss: last } of segments) {
    if (last) continue;
    for (let x = -LANE + 1; x < LANE; x += 1.8) paint(x + 0.3, gateZ - 4, 0.9, 3, 'line', 3);
  }
  paint(0, (roadEnd + length) / 2, w * 2, length - roadEnd, 'curb');
  addBuildings(level, pack, length, w, random);
}

function addRoad(paint: Paint, end: number, lane: number): void {
  paint(0, end / 2, lane * 2, end, 'asphalt');
  for (let z = 3; z < end - 2; z += 6) {
    for (const x of [-lane / 2, lane / 2]) paint(x, z, 0.18, 2.6, 'line', 2);
  }
  for (const s of [-0.22, 0.22]) paint(s, end / 2, 0.14, end, 'yellow', 2);
}

const HOUSES = 'abcdefgh'.split('').map((c) => `building_${c}`);

function addBuildings(level: LevelDef, pack: Pack, length: number, w: number, random: Random): void {
  const put = (model: string, x: number, z: number, yaw: number) =>
    level.decor.push({ model, pos: [x, -pack.bottom(model), z], yaw });
  for (const side of [-1, 1]) {
    for (const [row, offset] of [[0, 0], [1, 5]]) {
      let last = '';
      for (let z = -8 + offset; z < length + 8; ) {
        const choice = HOUSES.filter((h) => h !== last && (row === 0 || pack.size(h)[1] > 11));
        const model = choice[Math.floor(random() * choice.length)];
        const [width, , depth] = pack.size(model);
        // Houses face the street: their front is +z.
        put(model, side * (w + depth / 2 + row * 7.5), z + width / 2, (-side * Math.PI) / 2);
        z += width;
        last = model;
      }
    }
  }
  for (const [z, yaw] of [[-4, 0], [length + 4, Math.PI]]) {
    for (let x = -w + 2; x < w; x += 10) put(HOUSES[4 + Math.floor(random() * 4)], x + 3, z, yaw);
  }
}

/** Two tracks let into the floor, with a tunnel mouth wherever they pass a gate. */
function dressSubway({ level, def, segments, length, pack }: Site): void {
  const paint = painter(level);
  for (const { x } of def.trains ?? []) {
    paint(x, length / 2, 4.2, length, 'ballast');
    for (let z = 1; z < length; z += 1.5) paint(x, z, 2.6, 0.45, 'dark', 2);
    for (const s of [-0.8, 0.8]) paint(x + s, length / 2, 0.14, length, 'rail', 3);
    for (const s of [-1, 1]) paint(x + s * 2.35, length / 2, 0.4, length, 'yellow', 2);
    const mouths = [...segments.map((s) => [s.gateZ - (s.boss ? 0.5 : 0) - 0.5, Math.PI]), ...segments.map((s) => [s.gateZ + 0.5, 0])];
    for (const [z, yaw] of [[0.1, 0], ...mouths.filter(([z]) => z < length)]) {
      level.decor.push({ model: 'portal', pos: [x, -pack.bottom('portal'), z], yaw });
    }
  }
  for (let z = 6; z < length; z += 9) {
    for (const x of [-3, 3]) level.decor.push({ model: 'ceilinglight', pos: [x, level.ceiling - 0.25, z], yaw: 0 });
  }
}

/** Lowest point of the main cable, and how many straight pieces it is made of. */
const LOW = 4;
const STRANDS = 10;

const BOXES = ['container_red', 'container_blue', 'container_rust'];

/** Rails across the gravel, and a wall of containers down each side. */
function dressYard({ level, def, length, pack, random }: Site): void {
  const paint = painter(level);
  const w = def.halfWidth;
  for (const x of [-15, -5, 5, 15]) {
    paint(x, length / 2, 2.8, length, 'ballast');
    for (const s of [-0.75, 0.75]) paint(x + s, length / 2, 0.14, length, 'rail', 2);
  }
  const pick = () => BOXES[Math.floor(random() * BOXES.length)];
  const [across, high, long] = pack.size(BOXES[0]);
  const lift = -pack.bottom(BOXES[0]);
  for (const side of [-1, 1]) {
    for (let z = long / 2 - 4; z < length + 4; z += long + 0.35) {
      const rows = 2 + Math.floor(random() * 2);
      for (let i = 0; i < rows; i++) level.decor.push({ model: pick(), pos: [side * (w + across / 2 + 0.2), lift + i * high, z], yaw: 0 });
      if (random() < 0.6) level.decor.push({ model: pick(), pos: [side * (w + across * 1.7), lift + 3 * high, z], yaw: 0 });
      level.decor.push({ model: pick(), pos: [side * (w + across * 1.7), lift + 2 * high, z], yaw: 0 });
    }
  }
  for (const z of [-2, length + 2]) {
    for (let x = -w; x <= w; x += long + 0.3) {
      for (let i = 0; i < 3; i++) level.decor.push({ model: pick(), pos: [x, lift + i * high, z], yaw: Math.PI / 2 });
    }
  }
}

/** Towers over every gate, cables between them, and a long way down. */
function dressBridge({ level, def, segments, length, pack }: Site): void {
  const deck = def.deck ?? def.halfWidth;
  addRoad(painter(level), length, deck - 1.4);
  const out = deck + 1.6;
  const base = pack.bottom('tower');
  const top = 27;
  const towers = [-2, ...segments.map((s) => s.gateZ - (s.boss ? 0.5 : 0))];
  const paint = painter(level);
  for (const s of [-1, 1]) paint(s * (deck - 0.25), length / 2, 0.5, length, 'red', 3);
  for (const z of towers) {
    for (const s of [-1, 1]) level.decor.push({ model: 'tower', pos: [s * out, -base - 7, z], yaw: 0 });
    level.decor.push({ model: 'crossbeam', pos: [0, 15, z], yaw: 0 });
  }
  for (let i = 1; i < towers.length; i++) {
    const [from, to] = [towers[i - 1], towers[i]];
    const at = (k: number) => [LOW + (top - LOW) * (2 * k - 1) ** 2, from + (to - from) * k];
    for (let k = 0; k < STRANDS; k++) {
      const [y0, z0] = at(k / STRANDS);
      const [y1, z1] = at((k + 1) / STRANDS);
      for (const s of [-1, 1]) {
        level.decor.push({
          model: 'cable',
          pos: [s * out, (y0 + y1) / 2, (z0 + z1) / 2],
          yaw: 0,
          pitch: Math.atan2(z1 - z0, y1 - y0),
          scale: [1.6, Math.hypot(y1 - y0, z1 - z0) + 0.1, 1.6],
        });
        if (k > 0) level.decor.push({ model: 'cable', pos: [s * out, (y0 - 0.5) / 2, z0], yaw: 0, scale: [0.7, y0 + 0.5, 0.7] });
      }
    }
  }
}

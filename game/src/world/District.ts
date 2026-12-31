import { draw, type Random } from '../core/random';
import { PROPS, SCENERY, lookup, type BlockDef, type DistrictDef } from '../data';
import { propBounds } from '../entities/createProp';
import type { Pack } from '../assets/Pack';
import type { LevelDef } from './LevelDef';

const GATE_HEIGHT = 6;
export const DOOR = { width: 9, height: 5, thickness: 0.8 };
const LANE = 9;

/** One stretch of street, from its entrance to the gate at its far end. */
export interface Segment {
  block: BlockDef;
  startZ: number;
  gateZ: number;
  locks: number[][];
  boss: boolean;
}

export interface DistrictLayout {
  level: LevelDef;
  segments: Segment[];
}

/** Lays out one run: a random draw of blocks end to end, then the boss, between rows of buildings. */
export function layOutDistrict(def: DistrictDef, pack: Pack, random: Random): DistrictLayout {
  const blocks = [...draw(def.blocks, def.blocksPerRun, random), def.boss];
  const length = def.startLength + blocks.length * def.blockLength;
  const w = def.halfWidth;
  const level: LevelDef = {
    bounds: { minX: -w, maxX: w, minZ: 0, maxZ: length },
    wallHeight: 8,
    showWalls: false,
    ceiling: 34,
    playerStart: [0, 0.95, 5],
    boxes: [],
    ramps: [],
    props: [],
    decor: [],
    posts: [],
    paint: [],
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
  for (const s of segments) addBlock(level, s, pack);
  // The boss arena's far gate has no way through until M3 adds the next district.
  segments.forEach((s) => addGate(level, s.gateZ - (s.boss ? 0.5 : 0), w));
  addStreet(level, segments, length, w);
  addBuildings(level, pack, length, w, random);
  return { level, segments };
}

function addBlock(level: LevelDef, { block, startZ }: Segment, pack: Pack): void {
  for (const [pos, size, color] of block.boxes as [number[], number[], string][]) {
    level.boxes.push({ pos: [pos[0], pos[1], pos[2] + startZ], size, color });
  }
  for (const r of block.ramps) level.ramps.push({ ...r, fromZ: r.fromZ + startZ, toZ: r.toZ + startZ });

  for (const [model, x, z, yaw, floor = 0] of block.scenery as [string, number, number, number, number?][]) {
    const def = lookup(SCENERY, model, 'scenery');
    const at = [x, floor - pack.bottom(model), z + startZ];
    level.decor.push({ model, pos: at, yaw });
    const poleX = x + Math.cos(yaw) * (def.poleX ?? 0);
    const poleZ = z + startZ - Math.sin(yaw) * (def.poleX ?? 0);
    if (def.solid) addTurnedBox(level, [poleX, floor, poleZ], def.solid, yaw);
    if (def.legs) {
      for (const sx of [-0.5, 0.5]) {
        for (const sz of [-0.5, 0.5]) {
          const lx = sx * def.legs[0];
          const lz = sz * def.legs[1];
          const px = x + lx * Math.cos(yaw) + lz * Math.sin(yaw);
          const pz = z + startZ - lx * Math.sin(yaw) + lz * Math.cos(yaw);
          level.boxes.push({ pos: [px, 0.95, pz], size: [0.12, 1.9, 0.12], color: HIDDEN });
        }
      }
    }
    if (def.post && def.solid) level.posts.push({ x: poleX, z: poleZ, bottom: floor, top: floor + def.solid[1] });
  }

  for (const [type, x, z, yaw, floor = 0] of block.props as [string, number, number, number, number?][]) {
    const { half, center } = propBounds(lookup(PROPS, type, 'prop'));
    level.props.push({ type, pos: [x, floor + half.y - center.y + 0.01, z + startZ], yaw });
  }
}

/** Marks a collider whose looks come from a model. */
export const HIDDEN = '';

function addTurnedBox(level: LevelDef, [x, y, z]: number[], size: number[], yaw: number): void {
  level.boxes.push({ pos: [x, y + size[1] / 2, z], size, color: HIDDEN, yaw });
}

function addGate(level: LevelDef, z: number, w: number): void {
  const side = w - DOOR.width / 2;
  for (const s of [-1, 1]) {
    const x = s * (DOOR.width / 2 + side / 2);
    level.boxes.push({ pos: [x, GATE_HEIGHT / 2, z], size: [side, GATE_HEIGHT, 1], color: 'agency' });
    level.boxes.push({ pos: [x, GATE_HEIGHT + 0.15, z], size: [side, 0.3, 1.3], color: 'red' });
    level.boxes.push({ pos: [s * (DOOR.width / 2 + 0.3), GATE_HEIGHT / 2 + 0.4, z], size: [0.9, GATE_HEIGHT + 0.8, 1.6], color: 'dark' });
  }
  level.boxes.push({ pos: [0, DOOR.height + 0.6, z], size: [DOOR.width, 1.2, 1.2], color: 'dark' });
}

function addStreet(level: LevelDef, segments: Segment[], length: number, w: number): void {
  const boss = segments[segments.length - 1];
  const roadEnd = boss.startZ;
  const paint = (x: number, z: number, sx: number, sz: number, color: string, layer = 1) =>
    level.paint.push({ pos: [x, z, layer], size: [sx, sz], color });
  paint(0, roadEnd / 2, LANE * 2, roadEnd, 'asphalt');
  for (const s of [-1, 1]) paint(s * (LANE + 0.2), roadEnd / 2, 0.4, roadEnd, 'curb', 3);
  for (let z = 3; z < roadEnd - 2; z += 6) {
    for (const x of [-LANE / 2, LANE / 2]) paint(x, z, 0.18, 2.6, 'line', 2);
  }
  for (const s of [-0.22, 0.22]) paint(s, roadEnd / 2, 0.14, roadEnd, 'yellow', 2);
  // A crossing on the near side of every gate.
  for (const { gateZ, boss: last } of segments) {
    if (last) continue;
    for (let x = -LANE + 1; x < LANE; x += 1.8) paint(x + 0.3, gateZ - 4, 0.9, 3, 'line', 3);
  }
  paint(0, (roadEnd + length) / 2, w * 2, length - roadEnd, 'curb');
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

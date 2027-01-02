import { seeded, type Random } from '../core/random';
import type { LevelDef } from '../world/LevelDef';
import type { Block } from './loop';
import { lampPosts, SHELTERS, signalPosts } from './posts';
import { railSolids } from './rail';
import { raiseSkyline, type Tower } from './skyline';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Glow } from './dressing';
import type { Place } from './Place';
import { elevated, type Rails } from './Railway';
import type { Shape } from './Shape';
import { CROSSING, STREETS, type Grid } from './streets';

/** How far anyone can walk. */
const HALF = 46;
/** Higher than anyone can fly. */
export const CEILING = 42;

/** Made for one place alone. */
export interface Built {
  /** Instead of roads and pavements. */
  ground?: VertexData;
  /** Throws a shadow on the ground, and the rest, which does not. */
  solid: Shape;
  rest: Shape;
  glows: Glow[];
}

export interface CityPlan {
  grid: Grid;
  towers: Tower[];
  /** What nobody can see through, where things behind it are to be left out of the picture. */
  blocks?: readonly Block[];
  /** A day is spent here, with ways that may lead out. Without them this is only somewhere to look at. */
  place?: Place;
  /** Where trains run, if anywhere. */
  rails?: Rails;
  /** What there is where there are no streets, or besides them. */
  built?(): Built;
  /** Agents on guard, and where more of them drop in: x and z. */
  guards: [string, number, number][];
  drops: [number, number][];
  /** Cars at the curb: kind, x, z and which way they point. */
  parked: [string, number, number, number][];
}

const { avenue: A, street: S } = STREETS;

/** The four everyone sees first. */
export const CORNERS: Tower[] = [
  // Left and ahead: old limestone, stepping back.
  { plot: [-A - 26, S, -A, S + 31.2], style: 'limestone', tiers: [{ top: 42, inset: 0 }, { top: 68, inset: 2.6 }, { top: 90, inset: 5.2 }], shops: 5, seed: 11 },
  // Right and ahead: black steel, straight up.
  { plot: [A, S, A + 28.8, S + 35.2], style: 'bronze', tiers: [{ top: 145, inset: 0 }], shops: 5, seed: 23 },
  // Behind, on the left: brick.
  { plot: [-A - 28.8, -S - 33.6, -A, -S], style: 'chicago', tiers: [{ top: 51.8, inset: 0 }], shops: 5, seed: 37 },
  // Behind, on the right: glass on a foot of its own.
  { plot: [A, -S - 31, A + 27.9, -S], style: 'curtain', tiers: [{ top: 20.6, inset: 0 }, { top: 130, inset: 3.1 }], shops: 5, seed: 53 },
];

/** One crossing downtown, the same every time. */
export function layOutCrossing(): LevelDef & { city: CityPlan } {
  const towers = raiseSkyline(STREETS, CORNERS, seeded(1871));
  const block = (x: number, z: number, w: number, d: number, top: number, color = '') => ({ pos: [x, top / 2, z], size: [w, top, d], color });
  const boxes: LevelDef['boxes'] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      boxes.push(block((sx * (A + HALF)) / 2, (sz * (S + HALF)) / 2, HALF - A, HALF - S, CEILING));
      boxes.push(block((sx * (STREETS.curbX + HALF)) / 2, (sz * (STREETS.curbZ + HALF)) / 2, HALF - STREETS.curbX, HALF - STREETS.curbZ, STREETS.curb));
    }
  }
  boxes.push(...railSolids(CROSSING));
  const posts: LevelDef['posts'] = [];
  const post = (x: number, z: number, width: number, top: number) => {
    boxes.push({ pos: [x, top / 2, z], size: [width, top, width], color: '' });
    posts.push({ x, z, bottom: STREETS.curb, top });
  };
  for (const { x, z } of lampPosts(CROSSING, true)) post(x, z, 0.24, 8);
  for (const { pos: [x, , z], axis } of signalPosts(CROSSING)) post(x, z, 0.26, axis === 'z' ? 6.3 : 5.1);
  for (const [x, z] of SHELTERS) {
    boxes.push({ pos: [x, STREETS.curb + 2.5, z], size: [1.7, 0.1, 4.6], color: '' });
    for (const s of [-1, 1]) boxes.push({ pos: [x, STREETS.curb + 1.25, z + s * 2.3], size: [1.4, 2.5, 0.16], color: '' });
    boxes.push({ pos: [x, 0.34, z], size: [0.42, 0.5, 3.4], color: '' });
  }
  return {
    theme: 'downtown',
    tier: 4,
    bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
    wallHeight: 6,
    showWalls: false,
    ceiling: CEILING,
    playerStart: [3.6, 0.95, -30],
    boxes,
    ramps: [],
    props: furniture(seeded(1909)),
    decor: [],
    posts,
    paint: [],
    city: {
      grid: CROSSING,
      rails: elevated(CROSSING),
      towers,
      guards: [['agent', -4, 16], ['agent', 5, 20], ['agent', 11.8, 15], ['agent', -12, 24], ['riot', 1, 28], ['drone', -2, 34]],
      drops: [[-6, 18], [6, 26], [-20, 1], [20, -1], [0, 33], [-4, -38]],
      parked: parked(seeded(1922)),
    },
  };
}

/** What stands along the curb and can be thrown. */
function furniture(random: Random): LevelDef['props'] {
  const out: LevelDef['props'] = [];
  const { curb, curbX, curbZ } = STREETS;
  const inWay = [...lampPosts(CROSSING, true), ...signalPosts(CROSSING).map(({ pos: [x, , z] }) => ({ x, z }))];
  for (const side of [-1, 1]) {
    for (let z = -43; z < 44; z += 3.4 + random() * 4) {
      const x = side * (curbX + 0.62);
      const taken = inWay.some((p) => Math.hypot(p.x - x, p.z - z) < 1.3);
      if (taken || Math.abs(z) < S + 0.5 || SHELTERS.some(([sx, sz]) => sx * side > 0 && Math.abs(sz - z) < 3.6)) continue;
      const roll = random();
      const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      const put = (type: string, along: number) => out.push({ type, pos: [x, curb + 0.02, z + along], yaw });
      if (roll < 0.34) for (let i = 0; i < 2 + Math.floor(random() * 3); i++) put('newsbox', i * 0.56);
      else if (roll < 0.62) put('bin', 0);
      else if (roll < 0.76) put('mailbox', 0);
      else out.push({ type: 'hydrant', pos: [x, curb + 0.57, z], yaw });
    }
    for (let x = A + 3; x < 44; x += 7 + random() * 5) for (const along of [-1, 1]) out.push({ type: random() < 0.6 ? 'bin' : 'newsbox', pos: [along * x, curb + 0.02, side * (curbZ + 0.55)], yaw: side > 0 ? Math.PI : 0 });
  }
  return out;
}

function parked(random: Random): CityPlan['parked'] {
  const out: CityPlan['parked'] = [];
  const kinds = ['sedan', 'suv', 'sedan', 'suv', 'van', 'cab'];
  for (const side of [-1, 1]) {
    for (const along of [-1, 1]) {
      // Not at the bus stop, and not within reach of the crossing.
      for (let z = S + 9; z < 120; z += 6.1 + (random() < 0.3 ? 6 : 0) + random() * 0.5) {
        if (SHELTERS.some(([x, at]) => x * side > 0 && Math.abs(at - along * z) < 8)) continue;
        out.push([kinds[Math.floor(random() * kinds.length)], side * 7.88, along * z, side > 0 ? 0 : Math.PI]);
      }
    }
  }
  return out;
}

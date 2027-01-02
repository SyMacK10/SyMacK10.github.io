import { draw, seeded, type Random } from '../core/random';
import type { BoxDef, LevelDef } from '../world/LevelDef';
import type { FacadeName } from './facades';
import { CEILING, CORNERS, type CityPlan } from './plan';
import { lampPosts, sheltersIn, signalPosts } from './posts';
import type { Place } from './Place';
import { railSolids } from './rail';
import { SHOPS, stack, STYLES, TALL, type Tower } from './skyline';
import { ends, isBarred, LOOP, offLine, STREETS, type Grid } from './streets';
import { elevated } from './Railway';
import { DOWNTOWN, PLATFORM, SQUARE, waySolids } from './ways';

const { avenue: A, street: S, curb, curbX, curbZ } = STREETS;
const [, A2] = LOOP.avenues;
const [, S2] = LOOP.streets;

/** A piece of city between streets: west, south, east and north edge. */
export type Block = readonly [number, number, number, number];

/** Everything between the streets, as far as they are drawn. Nobody sees through it. */
function blocks(grid: Grid, square: boolean): Block[] {
  const end = ends(grid);
  const { avenues, streets, river } = grid;
  const out: Block[] = [];
  for (let i = 0; i <= avenues.length; i++) {
    for (let k = 0; k <= streets.length; k++) {
      const [x0, x1] = [i > 0 ? avenues[i - 1] + A : end.west, i < avenues.length ? avenues[i] - A : end.east];
      const [z0, z1] = [k > 0 ? streets[k - 1] + S : end.south, k < streets.length ? streets[k] - S : end.north];
      if (river && k === 1) continue;
      if (square && i === 1 && k === 1) {
        // The square lets light into the one in the middle.
        out.push([x0, z0, SQUARE.x0, z1], [SQUARE.x0, z0, x1, SQUARE.z0], [SQUARE.x0, SQUARE.z1, x1, z1]);
      } else out.push([x0, z0, x1, z1]);
    }
  }
  return out;
}

/** The block in the middle, all of it seen from close by. */
const MIDDLE: Tower[] = [
  CORNERS[1],
  { plot: [42.8, S, 62, SQUARE.z0 - 0.4], style: 'chicago', tiers: [{ top: 48, inset: 0 }], shops: SHOPS, seed: 61 },
  { plot: [62, S, A2 - A, SQUARE.z0], style: 'limestone', tiers: [{ top: 47, inset: 0 }, { top: 72, inset: 1.8 }], shops: SHOPS, seed: 67 },
  // Looks out over the square.
  { plot: [43, SQUARE.z0, SQUARE.x0, SQUARE.z1], style: 'curtain', tiers: [{ top: 20.6, inset: 0 }, { top: 138, inset: 1.4 }], shops: SHOPS, seed: 71, square: true },
  { plot: [A, 45.7, 42, S2 - S], style: 'ribbon', tiers: [{ top: 62, inset: 0 }], shops: SHOPS, seed: 73 },
  { plot: [42, SQUARE.z1, 60, S2 - S], style: 'chicago', tiers: [{ top: 44.6, inset: 0 }], shops: SHOPS, seed: 79 },
  { plot: [60, SQUARE.z1, A2 - A, S2 - S], style: 'gothic', tiers: [{ top: 58, inset: 0 }, { top: 92, inset: 2 }, { top: 116, inset: 4 }], shops: SHOPS, seed: 83 },
];

/** Wall to wall along every street. The first crossing is the one everybody knows. */
function raise(grid: Grid, random: Random, given: readonly Tower[], middle: readonly Tower[], busy: (a: number, b: number, at: number) => boolean): Tower[] {
  const towers = [...middle];
  const end = ends(grid);
  const { avenues, streets, river } = grid;
  let last: FacadeName = 'ribbon';
  const add = (plot: Tower['plot'], plain = false) => {
    const [style] = draw(STYLES.filter((s) => s !== last), 1, random);
    last = style;
    const [low, high] = TALL[style];
    const width = Math.min(plot[2] - plot[0], plot[3] - plot[1]);
    towers.push({ plot, style, tiers: stack(style, low + random() * (high - low), width, random), shops: SHOPS, seed: Math.floor(random() * 250) + 1, plain });
  };
  /** Fills one side of a block from one end to the other. */
  const fill = (from: number, to: number, open: boolean, put: (a: number, b: number, back: number) => void) => {
    const length = to - from;
    if (length < 6) return;
    const wanted = open ? Infinity : Math.max(1, Math.round(length / 23));
    for (let at = from, left = wanted; at < to - 0.5; left--) {
      const width = open ? 16 + random() * 14 : left <= 1 ? to - at : ((to - at) / left) * (0.85 + random() * 0.3);
      put(at, at + width, 20 + random() * 8);
      at += width + (open && random() < 0.22 ? 3.5 : 0);
    }
  };
  for (let i = 0; i <= avenues.length; i++) {
    for (let k = 0; k <= streets.length; k++) {
      if (k === 1 && (river || (middle.length > 0 && i === 1))) continue;
      const [west, east, south, north] = [i > 0, i < avenues.length, k > 0, k < streets.length];
      const [x0, x1] = [west ? avenues[i - 1] + A : end.west, east ? avenues[i] - A : end.east];
      const [z0, z1] = [south ? streets[k - 1] + S : end.south, north ? streets[k] - S : end.north];
      // Towers on the corners take their share of both sides.
      const deep = { west: [0, 0], east: [0, 0], south: [0, 0], north: [0, 0] } as Record<string, [number, number]>;
      for (const [atX, atZ, sx, sz] of [[west, south, 1, 1], [west, north, 1, -1], [east, south, -1, 1], [east, north, -1, -1]] as const) {
        if (!atX || !atZ) continue;
        const [cx, cz] = [sx > 0 ? x0 : x1, sz > 0 ? z0 : z1];
        const known = given.find(({ plot: [a, b, c, d] }) => (sx > 0 ? a : c) === cx && (sz > 0 ? b : d) === cz);
        const [w, d] = known ? [known.plot[2] - known.plot[0], known.plot[3] - known.plot[1]] : [23 + random() * 8, 23 + random() * 8];
        const plot: Tower['plot'] = [sx > 0 ? cx : cx - w, sz > 0 ? cz : cz - d, sx > 0 ? cx + w : cx, sz > 0 ? cz + d : cz];
        if (known) towers.push(known);
        else add(plot, busy(plot[0], plot[2], cz));
        deep[sx > 0 ? 'west' : 'east'][sz > 0 ? 0 : 1] = d;
        deep[sz > 0 ? 'south' : 'north'][sx > 0 ? 0 : 1] = w;
      }
      if (west) fill(z0 + deep.west[0], z1 - deep.west[1], !south || !north, (a, b, back) => add([x0, a, x0 + back, b]));
      if (east) fill(z0 + deep.east[0], z1 - deep.east[1], !south || !north, (a, b, back) => add([x1 - back, a, x1, b]));
      if (south) fill(x0 + deep.south[0], x1 - deep.south[1], !west || !east, (a, b, back) => add([a, z0, b, z0 + back], busy(a, b, z0)));
      if (north) fill(x0 + deep.north[0], x1 - deep.north[1], !west || !east, (a, b, back) => add([a, z1 - back, b, z1], busy(a, b, z1)));
    }
  }
  return towers;
}

/** Something stands in front of these: the stairs to the station, the bridge, the checkpoint. */
const busy = (a: number, b: number, at: number) => (at === -S && b > 126 && a < 156) || (Math.abs(at - S2) < S + 1 && (b < -30 ? a > -70 : a > 132 && a < 160));

/** What makes one town of streets different from the next. */
export interface Town {
  theme?: LevelDef['theme'];
  grid: Grid;
  place: Place;
  square?: boolean;
  corners?: readonly Tower[];
  middle?: readonly Tower[];
  /** Where a building is not to have signs, as something stands in front of it: from, to, and where its front is. */
  busy(a: number, b: number, at: number): boolean;
  solids: BoxDef[];
  props: LevelDef['props'];
  guards: CityPlan['guards'];
  drops: [number, number][];
  parked: CityPlan['parked'];
  seed: number;
  start: number[];
  built?: CityPlan['built'];
}

/** Everything that towns have in common: blocks of buildings, pavements, lamps and signals. */
export function layOutTown(town: Town): LevelDef & { city: CityPlan } {
  const { grid, place, square = false, corners = [], middle = [], seed } = town;
  const { play, avenues, streets, river } = grid;
  const solid = blocks(grid, square);
  const boxes: BoxDef[] = [];
  for (const [x0, z0, x1, z1] of solid) {
    const [a, b, c, d] = [Math.max(x0, play.minX), Math.max(z0, play.minZ), Math.min(x1, play.maxX), Math.min(z1, play.maxZ)];
    boxes.push({ pos: [(a + c) / 2, CEILING / 2, (b + d) / 2], size: [c - a, CEILING, d - b], color: '' });
  }
  const bounds = [play.minX, ...avenues.flatMap((x) => [x - curbX, x + curbX]), play.maxX];
  const rows = [play.minZ, ...streets.flatMap((z) => [z - curbZ, z + curbZ]), play.maxZ];
  for (let i = 0; i < bounds.length; i += 2) {
    for (let k = 0; k < rows.length; k += 2) {
      const [x, w] = [(bounds[i] + bounds[i + 1]) / 2, bounds[i + 1] - bounds[i]];
      for (const [z0, z1] of river && k === 2 ? [[rows[k], river[0]], [river[1], rows[k + 1]]] : [[rows[k], rows[k + 1]]]) boxes.push({ pos: [x, curb / 2, (z0 + z1) / 2], size: [w, curb, z1 - z0], color: '' });
    }
  }
  if (river) {
    // Two banks, and a deck for every avenue.
    const [low, high] = river;
    for (const [z0, z1] of [[play.minZ, low], [high, play.maxZ]]) boxes.push({ pos: [(play.minX + play.maxX) / 2, -4, (z0 + z1) / 2], size: [play.maxX - play.minX, 8, z1 - z0], color: '' });
    for (const x of avenues) {
      boxes.push({ pos: [x, -0.5, (low + high) / 2], size: [A * 2, 1, high - low], color: '' });
      for (const side of [-1, 1]) boxes.push({ pos: [x + (side * (curbX + A)) / 2, curb / 2, (low + high) / 2], size: [A - curbX, curb, high - low], color: '' });
    }
  }
  if (grid.elevated) boxes.push(...railSolids(grid));
  const posts: LevelDef['posts'] = [];
  const post = (x: number, z: number, width: number, top: number) => {
    boxes.push({ pos: [x, top / 2, z], size: [width, top, width], color: '' });
    posts.push({ x, z, bottom: curb, top });
  };
  for (const { x, z } of lampPosts(grid, true)) post(x, z, 0.24, 8);
  for (const { pos: [x, , z], axis } of signalPosts(grid)) post(x, z, 0.26, axis === 'z' ? 6.3 : 5.1);
  for (const [x, z] of sheltersIn(grid)) {
    boxes.push({ pos: [x, curb + 2.5, z], size: [1.7, 0.1, 4.6], color: '' });
    for (const s of [-1, 1]) boxes.push({ pos: [x, curb + 1.25, z + s * 2.3], size: [1.4, 2.5, 0.16], color: '' });
    boxes.push({ pos: [x, 0.34, z], size: [0.42, 0.5, 3.4], color: '' });
  }
  boxes.push(...town.solids);
  return {
    theme: town.theme ?? 'downtown',
    tier: 4,
    bounds: play,
    bare: river !== undefined,
    wallHeight: 6,
    showWalls: false,
    ceiling: CEILING,
    playerStart: town.start,
    boxes,
    ramps: [],
    props: town.props,
    decor: [],
    posts,
    paint: [],
    city: {
      grid,
      towers: raise(grid, seeded(seed), corners, middle, town.busy),
      blocks: solid,
      place,
      rails: grid.elevated ? elevated(grid) : undefined,
      guards: town.guards,
      drops: town.drops,
      parked: town.parked,
      built: town.built,
    },
  };
}

/** Downtown between the river and the checkpoint: four crossings, and four ways that may lead out of it. The same every day. */
export const layOutLoop = (): LevelDef & { city: CityPlan } =>
  layOutTown({
    grid: LOOP,
    place: DOWNTOWN,
    square: true,
    corners: CORNERS,
    middle: MIDDLE,
    busy,
    solids: waySolids(),
    props: [...litter(LOOP, seeded(1909), AT_WAYS), ...UPSTAIRS],
    guards: [['agent', -4, 16], ['agent', 5, 20], ['riot', 1, 28], ['agent', 11.8, 15]],
    drops: drops(),
    parked: park(LOOP, seeded(1922)),
    seed: 1871,
    start: [3.6, 0.95, -30],
  });

/** Anywhere in the streets with sky above it. */
function drops(): [number, number][] {
  const out: [number, number][] = [];
  const { play, avenues, streets } = LOOP;
  for (const x of avenues) for (let z = play.minZ + 8; z < play.maxZ - 6; z += 13) for (const s of [-3.4, 3.4]) if (Math.abs(z) > 7) out.push([x + s, z]);
  // Not under the railway, and not at the bridge.
  for (const z of streets.slice(1)) for (let x = play.minX + 18; x < play.maxX - 8; x += 13) out.push([x, z + (x % 2 ? 2 : -2)]);
  for (const x of [66, 78]) for (const z of [39, 56]) out.push([x, z]);
  return out;
}

const AT_WAYS = [[-31, S2 - 7], [-30.4, S2 + 7.2], [-23, S2 - 7], [78, 42], [78.6, 51], [70, 56], [64.5, 52], [132, S2 - 7], [131, S2 + 7], [126, S2 + 7.2], [120, -6.9], [124, 7], [134, 7.2]] as const;
/** Nothing thrown from the street gets past the edge of the platform, so there has to be something up there. */
const UPSTAIRS: LevelDef['props'] = ([['bin', 115.5, -6.9], ['newsbox', 116.4, -6.8], ['newsbox', 122.6, -6.9], ['newsbox', 123.2, -6.9], ['bin', 128.5, -6.9], ['mailbox', 137, -6.9], ['newsbox', 146.9, -6.2], ['bin', 146.9, -7.2]] as const).map(
  ([type, x, z]) => ({ type, pos: [x, PLATFORM.top + 0.02, z], yaw: 0 }),
);

/** What stands along the curb and can be thrown, and more of it in these places. */
export function litter(grid: Grid, random: Random, more: readonly (readonly [number, number])[]): LevelDef['props'] {
  const out: LevelDef['props'] = [];
  const { play, avenues, streets, river } = grid;
  const shelters = sheltersIn(grid);
  const inWay = [...lampPosts(grid, true), ...signalPosts(grid).map(({ pos: [x, , z] }) => ({ x, z }))];
  const put = (x: number, z: number, yaw: number, ax: number, az: number) => {
    if (inWay.some((p) => Math.hypot(p.x - x, p.z - z) < 1.3)) return;
    const roll = random();
    const add = (type: string, along = 0) => out.push({ type, pos: [x + ax * along, curb + 0.02, z + az * along], yaw });
    if (roll < 0.36) for (let i = 0; i < 2 + Math.floor(random() * 2); i++) add('newsbox', i * 0.56);
    else if (roll < 0.66) add('bin');
    else if (roll < 0.8) add('mailbox');
    else out.push({ type: 'hydrant', pos: [x, curb + 0.57, z], yaw });
  };
  for (const ax of avenues) {
    for (const side of [-1, 1]) {
      for (let z = play.minZ + 3; z < play.maxZ - 3; z += 6 + random() * 6) {
        if (offLine(streets, z) < S + 0.5 || (river && z > river[0] && z < river[1]) || (ax === 0 && shelters.some(([x, at]) => x * side > 0 && Math.abs(at - z) < 3.6))) continue;
        put(ax + side * (curbX + 0.62), z, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 1);
      }
    }
  }
  for (const sz of streets) {
    for (const side of [-1, 1]) {
      for (let x = play.minX + 4; x < play.maxX - 4; x += 8 + random() * 7) {
        if (offLine(avenues, x) < A + 2 || isBarred(grid, 'x', sz, side, x)) continue;
        put(x, sz + side * (curbZ + 0.55), side > 0 ? Math.PI : 0, 1, 0);
      }
    }
  }
  // At each way out there is enough to fight with.
  for (const [x, z] of more) put(x, z, random() * 6, 0.9, 0.3);
  return out;
}

const KINDS = ['sedan', 'suv', 'sedan', 'suv', 'van', 'cab'];

export function park(grid: Grid, random: Random): CityPlan['parked'] {
  const out: CityPlan['parked'] = [];
  const { avenues, streets, closed, play, river } = grid;
  const shelters = sheltersIn(grid);
  const kind = () => KINDS[Math.floor(random() * KINDS.length)];
  for (const ax of avenues) {
    for (const side of [-1, 1]) {
      for (let z = play.minZ - 76; z < play.maxZ + 76; z += 6.1 + (random() < 0.45 ? 7 : 0) + random() * 0.5) {
        if (offLine(streets, z) < S + 8.5 || (river && z > river[0] - 4 && z < river[1] + 4) || (ax === 0 && shelters.some(([x, at]) => x * side > 0 && Math.abs(at - z) < 8))) continue;
        out.push([kind(), ax + side * 7.88, z, side > 0 ? 0 : Math.PI]);
      }
    }
  }
  // Left where they stood when the street was closed.
  for (const sz of closed) {
    for (let x = play.minX + 20; x < play.maxX - 20; x += 11 + random() * 9) {
      if (offLine(avenues, x) < A + 5) continue;
      const side = random() < 0.5 ? -1 : 1;
      out.push([kind(), x, sz + side * (3.1 + random() * 1.3), (side * Math.PI) / -2 + (random() - 0.5) * 0.3]);
    }
  }
  return out;
}


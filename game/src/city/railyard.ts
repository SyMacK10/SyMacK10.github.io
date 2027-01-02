import { seeded } from '../core/random';
import type { BoxDef, LevelDef } from '../world/LevelDef';
import type { Glow } from './dressing';
import { Ground } from './ground';
import { boxcar, engine, flatcar, hopper, tankcar } from './models';
import type { Board, Lettering, Place, Way } from './Place';
import type { Built, CityPlan } from './plan';
import type { Rails } from './Railway';
import { along, solid } from './rooms';
import { Shape } from './Shape';
import { stack, TALL, type Tower } from './skyline';
import { nowhere } from './streets';

const play = { minX: -80, maxX: 80, minZ: -44, maxZ: 46 };
const TOP = 42;
/** Top of the walls that hold back the town on either side. */
const WALL = 6.5;
const MAIN = [38, 42.6];

type Kind = 'box' | 'tank' | 'hopper' | 'flat';
/** Wagons that stand about: kind, middle, and colour. */
const WAGONS: [Kind, number, number, string][] = [
  ['box', -62, 26, '#6b3226'], ['tank', -46.5, 26, '#2b2f33'], ['box', -18, 26, '#3f5a4a'], ['hopper', -2.5, 26, '#4a5560'], ['box', 30, 26, '#7a5a2c'],
  ['hopper', -56, 14, '#5b4a3c'], ['box', -40.5, 14, '#7a3324'], ['tank', -8, 14, '#8a8f90'], ['box', 7.5, 14, '#6b3226'], ['box', 31, 14, '#35506a'],
  ['box', -42, -2, '#35506a'], ['tank', -14, -2, '#2b2f33'], ['hopper', 1.5, -2, '#5b4a3c'], ['box', 30, -2, '#6b3226'], ['tank', 45.5, -2, '#a06a2a'],
  ['box', -45, -14, '#7a5a2c'], ['flat', -29.5, -14, ''], ['box', 4, -14, '#3f5a4a'], ['box', 19.5, -14, '#7a3324'], ['hopper', 52, -14, '#4a5560'],
];
const ROWS = [26, 14, -2, -14];
/** The train that is about to leave: engine, and what it pulls. */
const FREIGHT = { z: -35, engine: 70, flat: 42.5, deck: 1.1, half: 7.1 };
const LOADING = { x: 42.5, from: -28.6, to: -33.4 };
const SHED = { x0: 50, x1: 78, z0: 6, z1: 26, top: 9, door: [10, 22] as const, high: 5.6, back: 64 };
const SHED_MID = (SHED.door[0] + SHED.door[1]) / 2;
const DRAIN = { x: -26, half: 2.6, top: 4.2 };
const ROAD = { z: -24, half: 6.5, to: -50 };
/** Containers: x, z, how many on top of one another. */
const STACKS: [number, number, number][] = [[-66, -37.5, 3], [-66, -34.6, 2], [-52.5, -37.5, 2], [-52.5, -34.6, 1], [-39.5, -38, 2], [-4, -38.5, 3], [22, -24.5, 2], [-70, 4, 2], [66, -2, 2], [70, -16, 3]];
const BOX = { w: 12.2, h: 2.6, d: 2.5 };
const CRANE = { x0: 4, x1: 20, z: -31, top: 11.5 };
/** Masts with floodlights on them. */
const MASTS: [number, number][] = [[-72, 20], [-28, 20], [18, 20], [-62, -8], [-6, -8], [39, -8], [-30, -32], [26, -38.6], [62, -25], [60, 32], [-30, 33], [14, 33]];
const MAST = 15;

export const RAILYARD_WAYS: Way[] = [
  {
    id: 'truckgate', name: 'Truck gate', at: [-74, ROAD.z],
    locks: [-7.6, 7.6].map((d) => [-78.55, 1.7, ROAD.z + d, Math.PI / 2]),
    guards: [['riot', -72, -26], ['riot', -72, -22], ['agent', -68, -19], ['agent', -69, -29], ['marksman', -62, -24], ['suppressor', -66, -24], ['agent', -60, -20]],
    target: 'the gate motors', starts: 'The gate is rolling back', takes: 4,
    lesson: ['Trucks, three deep', 'They are parked nose to tail right across the road, and the drivers have taken the keys.'],
    memory: 'Trucks block the road behind the gate.',
    pays: { fragments: 45, pick: true },
  },
  {
    id: 'shed', name: 'Engine shed', at: [46, SHED_MID],
    locks: [SHED.door[0] - 1.4, SHED.door[1] + 1.4].map((z) => [SHED.x0 - 0.22, 1.7, z, -Math.PI / 2]),
    guards: [['agent', 44, 11], ['riot', 46, 17], ['agent', 43, 20], ['drone', 42, 16], ['agent', 39, 8]],
    target: 'the shed door', starts: 'The door is going up', takes: 3.4,
    bar: solid(SHED.x0 - 0.3, 0, SHED.door[0], SHED.x0 + 0.1, SHED.high, SHED.door[1]),
    lesson: ['An engine without wheels', 'Somebody took them off this morning. On the bench there are bandages, and today\'s loading list: one train, south side, leaves as soon as its brakes are off.'],
    memory: 'The engine in the shed has no wheels.',
    pays: { fragments: 20, pick: true, heal: true },
  },
  {
    id: 'drain', name: 'Storm drain', at: [DRAIN.x, -40],
    locks: [-4.4, 4.4].map((d) => [DRAIN.x + d, 1.7, play.minZ + 1.22, 0]),
    guards: [['agent', -30, -37], ['agent', -21, -36], ['marksman', -18, -30], ['riot', -26, -36]],
    target: 'the grating', starts: 'The grating is coming loose', takes: 3,
    bar: solid(DRAIN.x - DRAIN.half, 0, play.minZ + 0.9, DRAIN.x + DRAIN.half, DRAIN.top, play.minZ + 1.1),
    lesson: ['It ends after six metres', 'Behind the first grating there is a second, as thick as a wrist, and behind that the river stands up to the roof.'],
    memory: 'The storm drain is full of water.',
    pays: { fragments: 30, pick: true },
  },
  {
    id: 'freight', name: 'Freight train', at: [LOADING.x, -30],
    locks: [32.8, 52.2].map((x) => [x, 1.75, FREIGHT.z + 1.75, 0]),
    guards: [['agent', 36, -29], ['riot', 44, -27], ['agent', 50, -28.5], ['agent', 55, -25], ['marksman', 30, -30], ['drone', 46, -24]],
    target: 'the brakes', starts: 'The brakes are letting go', takes: 15,
    lesson: ['It is moving', 'Get up on the flat wagon.'],
    memory: 'Once its brakes are off, the freight train leaves. An alarm turns its signal red.',
  },
];

const RAILS: Rails = {
  top: 0.2, west: play.minX - 60, east: play.maxX + 60, speed: 19, cars: ['engine', 'wagon'],
  tracks: [{ way: 1, z: MAIN[0], first: 9, every: 37 }, { way: -1, z: MAIN[1], first: 26, every: 43 }],
};

function solids(): BoxDef[] {
  const out: BoxDef[] = [];
  for (const [kind, x, z] of WAGONS) out.push(solid(x - 7.3, 0, z - 1.42, x + 7.3, kind === 'flat' ? FREIGHT.deck : 3.75, z + 1.42));
  // The long wall, with a hole in it.
  const south = play.minZ + 1;
  out.push(solid(play.minX, 0, play.minZ, DRAIN.x - DRAIN.half, WALL, south), solid(DRAIN.x + DRAIN.half, 0, play.minZ, play.maxX, WALL, south), solid(DRAIN.x - DRAIN.half, DRAIN.top, play.minZ, DRAIN.x + DRAIN.half, WALL, south));
  // Nobody gets up there.
  out.push(solid(play.minX, WALL, play.minZ, play.maxX, TOP, south));
  out.push(solid(play.minX, 0, play.minZ, play.minX + 1, 3.2, ROAD.z - ROAD.half), solid(play.minX, 0, ROAD.z + ROAD.half, play.minX + 1, 3.2, play.maxZ));
  const { x0, x1, z0, z1, top, door, high, back } = SHED;
  out.push(solid(x0, 0, z0, x0 + 0.5, top, door[0]), solid(x0, 0, door[1], x0 + 0.5, top, z1), solid(x0, high, door[0], x0 + 0.5, top, door[1]));
  out.push(solid(x0, 0, z0, x1, top, z0 + 0.5), solid(x0, 0, z1 - 0.5, x1, top, z1), solid(back, 0, z0, x1, top, z1), solid(x0, top, z0, x1, top + 0.4, z1), solid(54.5, 0, SHED_MID - 1.5, back, 3.9, SHED_MID + 1.5));
  for (const [x, z, n] of STACKS) out.push(solid(x - BOX.w / 2, 0, z - BOX.d / 2, x + BOX.w / 2, n * BOX.h, z + BOX.d / 2));
  for (const x of [CRANE.x0, CRANE.x1]) for (const dz of [-3, 3]) out.push(solid(x - 0.3, 0, CRANE.z + dz - 0.3, x + 0.3, CRANE.top, CRANE.z + dz + 0.3));
  out.push(solid(CRANE.x0 - 2, CRANE.top, CRANE.z - 1, CRANE.x1 + 2, CRANE.top + 1.6, CRANE.z + 1));
  // The freight train: engine, wagon, the flat one, and one more.
  const { z, flat, half, deck } = FREIGHT;
  out.push(solid(flat - half, 0, z - 1.42, flat + half, deck, z + 1.42), solid(flat + half + 0.3, 0, z - 1.42, 79, 3.75, z + 1.42), solid(20.5, 0, z - 1.42, flat - half - 0.3, 3.75, z + 1.42));
  for (const [x, z] of MASTS) out.push(solid(x - 0.18, 0, z - 0.18, x + 0.18, MAST, z + 0.18));
  return out;
}

/** Lamps on the masts leave pools of light. */
const lit = ([x, , z]: number[]): number[] => {
  let sum = 0;
  for (const [mx, mz] of MASTS) sum += 1 / (1 + (Math.hypot(x - mx, z - mz) / 8.5) ** 2.4);
  const inside = x > SHED.x0 && z > SHED.z0 && z < SHED.z1 ? 0.5 : 1;
  return [0.66 + 0.95 * sum, 0.68 + 0.82 * sum, 0.72 + 0.6 * sum].map((v) => v * inside);
};

function layFloor(): Ground {
  const g = new Ground(lit);
  const far = 190;
  const plain = new Ground();
  const [GRAVEL, MUD] = ['#7c7973', '#5d5b57'];
  const { minX, maxX, minZ, maxZ } = play;
  g.flat(minX, ROAD.z + ROAD.half, maxX, maxZ, 0, GRAVEL, 'gravel').flat(ROAD.to, minZ, maxX, ROAD.z + ROAD.half, 0, GRAVEL, 'gravel').flat(minX, minZ, ROAD.to, ROAD.z - ROAD.half, 0, GRAVEL, 'gravel');
  g.flat(minX, ROAD.z - ROAD.half, ROAD.to, ROAD.z + ROAD.half, 0, '#54565a', 'road');
  // The walls on both sides of the yard, and a town beyond them that is a storey higher.
  const south = minZ + 1;
  for (const [a, b] of [[-far, DRAIN.x - DRAIN.half], [DRAIN.x + DRAIN.half, far]]) {
    for (let x = a; x < b; x += 24) g.upright(Math.min(b, x + 24), south, x, south, 0, WALL, '#8a857b', 'wall');
  }
  g.upright(DRAIN.x + DRAIN.half, south, DRAIN.x - DRAIN.half, south, DRAIN.top, WALL, '#8a857b', 'wall');
  for (let x = -far; x < far; x += 20) g.upright(x, maxZ, x + 20, maxZ, 0, WALL + 1.5, '#837d72', 'wall');
  const rest = (x0: number, z0: number, x1: number, z1: number, y: number) => plain.flat(x0, z0, x1, z1, y, MUD, 'gravel');
  rest(-far, minZ, minX, maxZ, 0);
  rest(maxX, minZ, far, maxZ, 0);
  rest(-far, -far, far, south - 0.5, WALL);
  rest(-far, maxZ + 0.5, far, far, WALL + 1.5);
  return g.join(plain);
}

function container(hex: string, skip = 'y'): Shape {
  const s = new Shape();
  const { w, h, d } = BOX;
  s.paint(hex, 'paint').block([0, h / 2, 0], [w - 0.1, h - 0.1, d - 0.1], skip);
  for (let x = -w / 2 + 0.5; x < w / 2 - 0.3; x += 0.62) for (const z of [-d / 2 + 0.03, d / 2 - 0.03]) s.block([x, h / 2, z], [0.26, h - 0.4, 0.07], 'yY');
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) s.block([x - Math.sign(x) * 0.09, h / 2, z - Math.sign(z) * 0.09], [0.18, h, 0.18]);
  for (const y of [0.08, h - 0.08]) for (const z of [-d / 2 + 0.07, d / 2 - 0.07]) s.block([0, y, z], [w, 0.16, 0.14]);
  return s;
}

function build(): Built {
  const s = new Shape();
  const r = new Shape();
  const glows: Glow[] = [];
  const wagon = { box: boxcar, tank: tankcar, hopper, flat: () => flatcar() };
  const side = Math.PI / 2;
  for (const [kind, x, z, hex] of WAGONS) s.add(wagon[kind](hex), [x, 0.2, z], side);
  s.add(engine(), [FREIGHT.engine, 0.2, FREIGHT.z], side).add(boxcar('#3f5a4a'), [57.4, 0.2, FREIGHT.z], side).add(boxcar('#6b3226'), [27.6, 0.2, FREIGHT.z], side);
  // Its deck lies as high as the top of the loading ramp.
  s.add(flatcar(), [FREIGHT.flat, 0, FREIGHT.z], side);
  s.paint('#6f6d68', 'concrete').quad([LOADING.x - 2.5, 0, LOADING.from], [LOADING.x + 2.5, 0, LOADING.from], [LOADING.x + 2.5, FREIGHT.deck, LOADING.to], [LOADING.x - 2.5, FREIGHT.deck, LOADING.to]);
  for (const e of [-1, 1]) {
    const x = LOADING.x + e * 2.5;
    const [p, q, t] = [[x, 0, LOADING.from], [x, FREIGHT.deck, LOADING.to], [x, 0, LOADING.to]] as [[number, number, number], [number, number, number], [number, number, number]];
    if (e > 0) s.face(p, t, q);
    else s.face(p, q, t);
    s.paint('#d8a92a', 'paint').tube([x, 0.03, LOADING.from], [x, FREIGHT.deck + 0.03, LOADING.to], 0.05, 0.05, 5).paint('#6f6d68', 'concrete');
  }

  // Rails: close by with every sleeper, farther away without.
  for (const [z, from, to] of [...ROWS.map((z) => [z, -96, 47]), ...MAIN.map((z) => [z, -190, 190]), [FREIGHT.z, 14, 190], [SHED_MID, 46, 64]]) {
    for (const dz of [-0.72, 0.72]) r.paint('#85817c', 'steel').box([from, 0.1, z + dz - 0.035], [to, 0.2, z + dz + 0.035], 'yxX');
    r.paint('#3a3029', 'wood');
    for (let x = Math.max(-84, from); x < Math.min(84, to); x += 1) r.box([x - 0.12, 0, z - 1.25], [x + 0.12, 0.09, z + 1.25], 'y');
  }
  const colors = ['#8a3a26', '#2f5a72', '#a06a2a', '#46604a', '#7b7f82'];
  STACKS.forEach(([x, z, n], i) => {
    for (let k = 0; k < n; k++) s.add(container(colors[(i * 2 + k) % colors.length]), [x, k * BOX.h, z]);
  });
  s.add(container(colors[1], ''), [(CRANE.x0 + CRANE.x1) / 2, 6.4, CRANE.z]);
  s.paint('#d8a02a', 'paint');
  for (const x of [CRANE.x0, CRANE.x1]) {
    for (const dz of [-3, 3]) s.tube([x, 0.4, CRANE.z + dz], [x, CRANE.top, CRANE.z + dz * 0.35], 0.3, 0.26, 6).block([x, 0.3, CRANE.z + dz], [0.7, 0.6, 1.1]);
    s.block([x, 4, CRANE.z], [0.3, 0.3, 4.7]);
  }
  s.box([CRANE.x0 - 2, CRANE.top, CRANE.z - 1], [CRANE.x1 + 2, CRANE.top + 1.6, CRANE.z + 1]).paint('#3a3d40', 'iron').block([12, CRANE.top - 0.4, CRANE.z], [2.4, 0.9, 2.4]);
  for (const dx of [-4, 4]) s.tube([12 + dx * 0.2, CRANE.top - 0.6, CRANE.z], [12 + dx, 9, CRANE.z], 0.04, 0.04, 4);

  // The engine shed: brick, a row of windows under the roof, and light inside.
  const { x0, x1, z0, z1, top, door, high, back } = SHED;
  s.paint('#6e4335', 'stone').box([x0, 0, z0], [x1, top, z0 + 0.5], 'y').box([x0, 0, z1 - 0.5], [x1, top, z1], 'y').box([x0, 0, z0 + 0.5], [x0 + 0.5, top, door[0]], 'yzZ').box([x0, 0, door[1]], [x0 + 0.5, top, z1 - 0.5], 'yzZ').box([x0, high, door[0]], [x0 + 0.5, top, door[1]], 'zZ').box([back, 0, z0 + 0.5], [back + 0.4, top, z1 - 0.5], 'yzZ');
  s.paint('#55352a', 'stone');
  for (const x of along(x0 + 0.4, x1 - 0.4, 4)) for (const [z, n] of [[z0, -1], [z1, 1]]) s.block([x, top / 2, z + n * 0.12], [0.7, top, 0.3], 'y');
  s.box([x0 - 0.2, top, z0 - 0.3], [x1, top + 0.3, z1 + 0.3]).paint('#34383a', 'iron');
  const ridge = top + 3.4;
  const mid = (z0 + z1) / 2;
  s.quad([x0 - 0.3, top + 0.3, z0 - 0.4], [x0 - 0.3, ridge, mid], [x1, ridge, mid], [x1, top + 0.3, z0 - 0.4]).quad([x1, top + 0.3, z1 + 0.4], [x1, ridge, mid], [x0 - 0.3, ridge, mid], [x0 - 0.3, top + 0.3, z1 + 0.4]);
  s.paint('#6e4335', 'stone').face([x0 - 0.1, top + 0.3, z1], [x0 - 0.1, ridge - 0.1, mid], [x0 - 0.1, top + 0.3, z0]);
  s.paint('#ffdca0', 'glassware', 'lamp');
  for (const x of along(x0 + 2.4, x1 - 2.4, 4)) for (const z of [z0 - 0.01, z1 + 0.01]) s.block([x, 6.6, z], [2, 1.9, 0.04]);
  s.block([57, 7.6, mid - 5], [6, 0.08, 0.3]).block([57, 7.6, mid + 5], [6, 0.08, 0.3]);
  glows.push({ at: [57, 7.5, mid - 5], color: '#ffd9a0', size: 5, strength: 0.5 }, { at: [57, 7.5, mid + 5], color: '#ffd9a0', size: 5, strength: 0.5 });
  const stripped = engine();
  s.add(stripped, [61.5, 0.45, SHED_MID], -side).paint('#8b6b42', 'wood');
  for (const x of [56, 59, 62]) for (const dz of [-0.9, 0.9]) s.block([x, 0.3, SHED_MID + dz], [0.5, 0.6, 0.6]);

  // Masts.
  for (const [x, z] of MASTS) {
    s.paint('#4a4f52', 'iron').tube([x, 0, z], [x, MAST, z], 0.19, 0.11, 7).block([x, MAST, z], [2.6, 0.14, 0.2]);
    for (const dx of [-1, 0, 1]) for (const n of [-1, 1]) {
      s.paint('#2c2e30', 'iron').block([x + dx, MAST - 0.25, z + n * 0.3], [0.7, 0.5, 0.3]).paint('#fff0cc', 'glassware', 'lamp').block([x + dx, MAST - 0.3, z + n * 0.47], [0.6, 0.4, 0.03]);
    }
    for (const n of [-1, 1]) glows.push({ at: [x, MAST - 0.3, z + n * 0.5], color: '#ffe6b8', size: 9, strength: 0.75, way: [0, -0.25, n] });
  }

  // The drain, with water behind the second grating.
  const inside = play.minZ - 5;
  r.paint('#4d4a44', 'concrete').box([DRAIN.x - DRAIN.half - 0.6, 0, inside], [DRAIN.x - DRAIN.half, DRAIN.top, play.minZ + 1], 'xyYz').box([DRAIN.x + DRAIN.half, 0, inside], [DRAIN.x + DRAIN.half + 0.6, DRAIN.top, play.minZ + 1], 'XyYz').box([DRAIN.x - DRAIN.half, DRAIN.top, inside], [DRAIN.x + DRAIN.half, DRAIN.top + 0.5, play.minZ + 1], 'xXYz').box([DRAIN.x - DRAIN.half, -0.3, inside], [DRAIN.x + DRAIN.half, 0.02, play.minZ + 1], 'yxXz');
  r.paint('#16302e', 'water').box([DRAIN.x - DRAIN.half, 0, inside - 0.2], [DRAIN.x + DRAIN.half, DRAIN.top, inside], 'z');
  for (let i = 0; i < 9; i++) r.paint('#2a2f30', 'iron').tube([DRAIN.x - 2.4 + i * 0.6, 0, inside + 1], [DRAIN.x - 2.4 + i * 0.6, DRAIN.top, inside + 1], 0.11, 0.11, 7);
  s.paint('#a39c8e', 'stone').box([DRAIN.x - DRAIN.half - 0.5, 0, play.minZ + 1], [DRAIN.x - DRAIN.half, DRAIN.top + 0.5, play.minZ + 1.16], 'yz').box([DRAIN.x + DRAIN.half, 0, play.minZ + 1], [DRAIN.x + DRAIN.half + 0.5, DRAIN.top + 0.5, play.minZ + 1.16], 'yz').box([DRAIN.x - DRAIN.half, DRAIN.top, play.minZ + 1], [DRAIN.x + DRAIN.half, DRAIN.top + 0.5, play.minZ + 1.16], 'zxX');

  // A fence on the west side, the posts of the gate, and trucks behind it.
  const fence = (from: number, to: number) => {
    r.paint('#7c8182', 'concrete').box([play.minX + 0.4, 0, from], [play.minX + 0.7, 3.2, to], 'y');
    for (let z = from; z <= to; z += 4) r.paint('#6a6e70', 'concrete').block([play.minX + 0.55, 1.7, z], [0.5, 3.4, 0.4], 'y');
  };
  fence(play.minZ + 1, ROAD.z - ROAD.half);
  fence(ROAD.z + ROAD.half, play.maxZ);
  for (const d of [-1, 1]) s.paint('#8f8b82', 'concrete').block([play.minX + 0.7, 2.4, ROAD.z + d * (ROAD.half + 1.1)], [1.4, 4.8, 2.2], 'y');
  for (const [x, z] of [[-87, -28.5], [-87, -24], [-87, -19.5], [-97, -26], [-97, -21.5], [-107, -24]]) {
    r.paint('#1d2226', 'paint').box([x - 4, 1, z - 1.25], [x + 1.6, 3.9, z + 1.25], 'y').paint('#2a3136', 'carpaint').box([x + 1.7, 0.6, z - 1.15], [x + 3.7, 3, z + 1.15], 'y').paint('#10161a', 'carglass').box([x + 3.7, 1.8, z - 1], [x + 3.73, 2.7, z + 1], 'x');
    r.paint('#fff2d8', 'glassware', 'lamp').block([x + 3.72, 1, z - 0.85], [0.04, 0.2, 0.34]).block([x + 3.72, 1, z + 0.85], [0.04, 0.2, 0.34]);
    for (const dx of [-3, -1.8, 2.6]) r.paint('#17181a', 'rubber').tube([x + dx, 0.5, z - 1.2], [x + dx, 0.5, z + 1.2], 0.5, 0.5, 10);
  }
  // A viaduct along the north side, blind arches all the way.
  for (let x = -92; x <= 92; x += 8) s.paint('#6b665d', 'stone').block([x, (WALL + 1.5) / 2, play.maxZ - 0.15], [1.3, WALL + 1.5, 0.5], 'yZ');
  r.paint('#7a746a', 'stone').box([-190, WALL + 1.3, play.maxZ - 0.4], [190, WALL + 1.9, play.maxZ + 0.4], 'yxX').box([-190, WALL - 0.1, play.minZ + 0.4], [190, WALL + 0.4, play.minZ + 1.25], 'xX');
  return { ground: layFloor().build(), solid: s, rest: r, glows };
}

function gate(): Shape {
  const s = new Shape();
  const [a, b] = [ROAD.z - ROAD.half, ROAD.z + ROAD.half];
  s.paint('#39424a', 'iron').box([-79.5, 0.15, a], [-79.3, 3.6, b]);
  for (let z = a + 0.3; z < b; z += 0.9) s.paint('#2b3238', 'iron').block([-79.26, 1.9, z], [0.1, 3.4, 0.12], 'x');
  return s.paint('#d8a92a', 'paint').box([-79.55, 0.15, a], [-79.2, 0.45, b]).box([-79.55, 3.4, a], [-79.2, 3.6, b]);
}

function shutter(): Shape {
  const s = new Shape();
  const n = 16;
  for (let i = 0; i < n; i++) s.paint(i % 2 ? '#5f6b64' : '#55615a', 'steel').box([SHED.x0 - 0.12, (i * SHED.high) / n, SHED.door[0]], [SHED.x0 - 0.02, ((i + 1) * SHED.high) / n, SHED.door[1]], 'X');
  return s;
}

function grating(): Shape {
  const s = new Shape();
  s.paint('#3d4446', 'iron');
  const z = play.minZ + 0.95;
  for (let i = 0; i < 12; i++) s.block([DRAIN.x - 2.42 + i * 0.44, DRAIN.top / 2, z], [0.07, DRAIN.top, 0.07], 'yY');
  for (const y of [0.1, 1.4, 2.8, DRAIN.top - 0.1]) s.block([DRAIN.x, y, z], [DRAIN.half * 2, 0.1, 0.1]);
  return s;
}

const LETTERING: Lettering[] = [
  { text: 'GATE 9  TRUCKS ONLY', ink: '#ffffff', ground: '#14532d' },
  { text: 'ENGINE SHED 4', ink: '#1a1a1a', ground: '#e0d7c0' },
  { text: 'OUTFALL  KEEP CLEAR', ink: '#1a1a1a', ground: '#ffc531' },
  { text: 'LOADING  SOUTH SIDE', ink: '#ffffff', ground: '#1f2d3a' },
];
const BOARDS: Board[] = [
  { text: 0, at: [-78.5, 4.15, ROAD.z + ROAD.half + 1.1], right: [0, 1], width: 2.2 },
  { text: 0, at: [-78.5, 4.15, ROAD.z - ROAD.half - 1.1], right: [0, 1], width: 2.2 },
  { text: 1, at: [SHED.x0 - 0.14, 7.4, SHED_MID], right: [0, -1], width: 7.6 },
  { text: 2, at: [DRAIN.x, DRAIN.top + 1.1, play.minZ + 1.06], right: [-1, 0], width: 5 },
  { text: 3, at: [12, CRANE.top + 0.8, CRANE.z + 1.06], right: [-1, 0], width: 8.6 },
  { text: 3, at: [12, CRANE.top + 0.8, CRANE.z - 1.06], right: [1, 0], width: 8.6 },
];

/** Rows of wagons between two walls, as the lights come on. */
export const RAILYARD: Place = {
  id: 'railyard',
  name: 'The rail yard',
  intro: 'Nothing leaves here without papers. There are four ways out on the map.',
  find: 'Find a way out of the yard',
  between: 'the tracks',
  ways: RAILYARD_WAYS,
  away: {
    by: 'foot', from: [FREIGHT.flat - FREIGHT.half, 1.5, FREIGHT.z - 1.6], to: [FREIGHT.flat + FREIGHT.half, 6, FREIGHT.z + 1.5], mark: [FREIGHT.flat, 2.2, FREIGHT.z],
    go: 'Get on the flat wagon', sealed: 'The signal is red',
  },
  alarm: { text: 'The alarm is out. Every signal in the yard goes red for a minute.', seconds: 60 },
  active: [3, 8],
  mix: { agent: 5, riot: 2, drone: 2, marksman: 1 },
  stock: ['drum', 'chest', 'spool', 'gas'],
  boss: 'commander',
  ending: [
    'The couplings bang, one after another, and the yard begins to slide away.',
    'You lie flat on the planks. Lights, a wall, a bridge, more lights.',
    'Where the train slows down, you jump. In front of you is the river, and behind it the edge of the city.',
  ],
  next: 'river',
  map: { rails: [...ROWS.map((z) => [play.minX, z, 47, z] as const), ...MAIN.map((z) => [play.minX, z, play.maxX, z] as const), [14, FREIGHT.z, play.maxX, FREIGHT.z]] },
  fittings: {
    still: () => new Shape().paint('#4a4f52', 'iron').tube([77, 0, -31.5], [77, 5.6, -31.5], 0.1, 0.1, 6).block([76.9, 5, -31.5], [0.3, 1.5, 0.6]),
    moving: [
      { name: 'yard-gate', way: 'truckgate', at: [0, 0, 0], shape: gate, move: (mesh, s) => (mesh.position.z = s * (ROAD.half * 2 - 0.4)) },
      {
        name: 'shed-door', way: 'shed', at: [0, 0, 0], shape: shutter,
        move(mesh, s) {
          mesh.scaling.y = 1 - 0.95 * s;
          mesh.position.y = SHED.high * 0.95 * s;
        },
      },
      { name: 'grating', way: 'drain', at: [0, 0, 0], shape: grating, move: (mesh, s) => (mesh.position.y = s * (DRAIN.top - 0.2)) },
    ],
    fields: [[play.minX + 1, play.maxZ - 10, play.minX + 1, play.maxZ], [play.maxX - 0.6, SHED.z1, play.maxX - 0.6, play.maxZ], [play.maxX - 0.6, play.minZ + 1, play.maxX - 0.6, SHED.z0]],
    boards: BOARDS,
    lettering: LETTERING,
    shine(out, started, time) {
      const go = started('freight');
      out.push({ at: [76.6, go ? 4.6 : 5.4, -31.5], color: go ? '#2dffb0' : '#ff3b2a', size: 4, strength: 1 });
      if (go) out.push({ at: [FREIGHT.engine + 7, 2.95, FREIGHT.z], color: '#fff2da', size: 7, strength: 1 }, { at: [FREIGHT.engine - 3.5, 4.1, FREIGHT.z], color: '#ffb545', size: 5, strength: time % 1 < 0.5 ? 1 : 0.1 });
      const open = started('truckgate');
      for (const d of [-1, 1]) out.push({ at: [-78.9, 5, ROAD.z + d * (ROAD.half + 1.1)], color: open ? '#ffb545' : '#ff3b2a', size: 3.4, strength: open && time % 0.9 < 0.45 ? 0.2 : 0.9 });
    },
  },
};

/** A town all around, half gone in the haze. */
function horizon(): Tower[] {
  const random = seeded(1968);
  const out: Tower[] = [];
  const styles = ['chicago', 'limestone', 'bronze', 'ribbon', 'gothic', 'curtain'] as const;
  const row = (from: number, to: number, place: (a: number, b: number, d: number) => Tower['plot'], tall: number) => {
    for (let at = from; at < to; ) {
      const width = 20 + random() * 16;
      const style = styles[Math.floor(random() * styles.length)];
      const [low, high] = TALL[style];
      out.push({ plot: place(at, at + width, 20 + random() * 8), style, tiers: stack(style, (low + random() * (high - low)) * tall, width, random), shops: 0, seed: Math.floor(random() * 250) + 1, plain: true });
      at += width + 2 + random() * 16;
    }
  };
  row(-150, 150, (a, b, d) => [a, play.maxZ + 14, b, play.maxZ + 14 + d], 0.55);
  row(-170, 170, (a, b, d) => [a, play.maxZ + 62, b, play.maxZ + 62 + d], 1);
  row(-150, 150, (a, b, d) => [a, play.minZ - 14 - d, b, play.minZ - 14], 0.5);
  row(-60, 60, (a, b, d) => [play.maxX + 34, a, play.maxX + 34 + d, b], 0.6);
  row(-60, 60, (a, b, d) => [play.minX - 50 - d, a, play.minX - 50, b], 0.7);
  return out;
}

/** What lies about between the tracks. */
function litter(): LevelDef['props'] {
  const random = seeded(1911);
  const out: LevelDef['props'] = [];
  const put = (x: number, z: number) => {
    const roll = random();
    const type = roll < 0.34 ? 'drum' : roll < 0.46 ? 'gas' : roll < 0.78 ? 'chest' : 'spool';
    out.push({ type, pos: [x, 0.12, z], yaw: random() * 6 });
    if (type === 'chest' && random() < 0.55) out.push({ type, pos: [x, 0.94, z], yaw: random() * 0.5 });
    if (type === 'drum' && random() < 0.6) out.push({ type, pos: [x + 0.72, 0.12, z + 0.1], yaw: 0 });
  };
  const clear = (x: number, z: number) => !WAGONS.some(([, wx, wz]) => Math.abs(x - wx) < 8.4 && Math.abs(z - wz) < 2.4) && !STACKS.some(([sx, sz]) => Math.abs(x - sx) < 7.4 && Math.abs(z - sz) < 2.4) && !MASTS.some(([mx, mz]) => Math.hypot(x - mx, z - mz) < 1.3);
  for (const z of [30, 20, 6, -8, -20]) {
    for (let x = -70; x < 44; x += 8 + random() * 6) {
      const at = z + (random() - 0.5) * 4;
      if (clear(x, at)) put(x, at);
    }
  }
  for (const [x, z] of [[-67, -18.5], [-70, -30.4], [-63, -29], [-58, -19], [-74, -18], [-20, -40], [-32.5, -40], [-34, -36], [-17, -37], [44, 8], [42, 23.5], [46, 24.5], [40, 12], [47, 8.2], [34, -28], [48.5, -30.5], [51, -25], [56, -30.5], [38, -31], [29, -28], [60, -29]]) if (clear(x, z)) put(x, z);
  return out;
}

export const layOutRailyard = (): LevelDef & { city: CityPlan } => {
  const drops: [number, number][] = [];
  for (const z of [32, 20, 6, -8, -20]) for (let x = -66; x < 44; x += 11) if (!MASTS.some(([mx, mz]) => Math.hypot(x - mx, z - mz) < 1.5)) drops.push([x, z]);
  return {
    theme: 'railyard',
    tier: 4,
    bounds: play,
    wallHeight: 3,
    showWalls: false,
    ceiling: TOP,
    playerStart: [-5, 0.95, -32],
    boxes: solids(),
    ramps: [{ x: LOADING.x, width: 5, fromZ: LOADING.from, toZ: LOADING.to, height: FREIGHT.deck }],
    props: litter(),
    decor: [],
    posts: MASTS.map(([x, z]) => ({ x, z, bottom: 0, top: MAST })),
    paint: [],
    city: { grid: nowhere(play), towers: horizon(), place: RAILYARD, rails: RAILS, guards: [['agent', 8, -20], ['agent', 16, -19], ['riot', 12, -22], ['agent', 0, -22]], drops, parked: [], built: build },
  };
};

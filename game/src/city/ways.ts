import type { BoxDef } from '../world/LevelDef';
import type { Board, Lettering, Place, Way } from './Place';
import { RAIL } from './rail';
import { Shape } from './Shape';
import { LOOP, STREETS } from './streets';

export type WayId = string;

const { curb, street: S } = STREETS;
const [, A2] = LOOP.avenues;
const [, S2] = LOOP.streets;
const { play } = LOOP;

/** The square, cut out of the block in the middle, and the way down to the subway on it. */
export const SQUARE = { x0: 62, x1: A2 - STREETS.avenue, z0: 30, z1: 62 };
const HOUSE = { x0: 68.6, x1: 75, z0: 41.4, z1: 50.6, top: 3.9, door: 2.5, front: 72.2 };
const BRIDGE = { pivot: play.minX - 2.5, length: 27, half: 9, up: 1.36, jam: 0.86 };
const TENDER = { x0: play.minX + 1, x1: play.minX + 5.5, near: 6.5, far: 10.3, top: 5 };
export const PLATFORM = { x0: 112, x1: 148, edge: -3.62, back: -7.6, top: RAIL.top + 1.02, roof: 11.5 };
const STAIRS = { x0: 133.4, x1: 146, z0: -9.7, z1: -7.9 };
/** Foot and head of the stairs to the platform. */
export const STEPS = { x0: STAIRS.x0, x1: STAIRS.x1, z: (STAIRS.z0 + STAIRS.z1) / 2 };
const GANTRY = { x: play.maxX - 1.2, half: 9.6, top: 8 };
const PLANT = { x: play.maxX - 8, off: 8.2, size: [2.6, 2.3, 2] as const };

export const WAYS: Way[] = [
  {
    id: 'bridge', name: 'River bridge', at: [play.minX + 3, S2],
    locks: [-1, 1].map((s) => [TENDER.x1 + 0.22, 2.1, S2 + s * 8.4, Math.PI / 2]),
    guards: [['agent', -28, S2 - 2], ['riot', -33, S2 + 3], ['agent', -25, S2 + 4], ['marksman', -36, S2 - 4], ['agent', -20, S2]],
    target: 'the bridge controls', starts: 'The bridge is coming down', takes: 4.4,
    lesson: ['The bridge jams', 'In the log: it has jammed at the same minute every day this month. The last line reads: gone home by train.'],
    memory: 'The bridge jams halfway.',
    pays: { fragments: 45 },
  },
  {
    id: 'tunnel', name: 'Subway', at: [HOUSE.x1 + 1, (HOUSE.z0 + HOUSE.z1) / 2],
    locks: [HOUSE.z0 + 0.9, HOUSE.z1 - 0.9].map((z) => [HOUSE.x1 + 0.22, 1.7, z, Math.PI / 2]),
    guards: [['agent', 78, 38], ['agent', 79, 54], ['riot', 79.5, 46], ['drone', 84, 46]],
    target: 'the shutter', starts: 'The shutter is going up', takes: 2.6,
    lesson: ['The tunnel has come down', 'Rubble up to the ceiling. Scratched into the wall, in your own handwriting: NOT DOWN. UP.'],
    memory: 'The tunnel is full of rubble.',
    pays: { fragments: 15, pick: true, heal: true },
  },
  {
    id: 'checkpoint', name: 'Checkpoint', at: [GANTRY.x - 3, S2],
    locks: [-1, 1].map((s) => [PLANT.x - PLANT.size[0] / 2 - 0.22, 1.35, S2 + s * PLANT.off, -Math.PI / 2]),
    guards: [['riot', 134, S2 - 2.5], ['riot', 134, S2 + 2.5], ['agent', 138, S2], ['marksman', 145, S2], ['agent', 129, S2 - 4], ['suppressor', 141, S2 + 3]],
    target: 'the generators', starts: 'The field is failing', takes: 3.4,
    lesson: ['The field feeds itself', 'It is back, and stronger. In the guard book: no train is to stop at Quarry Street. Relays are on the platform. Keep everyone off them.'],
    memory: 'The field comes back.',
    pays: { fragments: 25, pick: true },
  },
  {
    id: 'station', name: 'Quarry Street station', at: [(PLATFORM.x0 + PLATFORM.x1) / 2, -4],
    locks: [PLATFORM.x0 + 1.5, PLATFORM.x1 - 6].map((x) => [x, PLATFORM.top + 1.25, PLATFORM.back + 0.55, 0]),
    guards: [['agent', 118, -3], ['agent', 124, 3], ['marksman', 140, 4], ['drone', 130, -8], ['riot', 128, 0]],
    target: 'the signal relays', starts: 'The signal turns red', takes: 0.8,
    lesson: ['The next train has to stop', 'Be on the platform when it does.'],
    memory: 'With the relays broken, the train stops at Quarry Street. Go there first: an alarm anywhere else stops the trains.',
  },
];

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): BoxDef => ({
  pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  size: [x1 - x0, y1 - y0, z1 - z0],
  color: '',
});

/** Concrete blocks in the road before the checkpoint: x, z and yaw. */
const BLOCKS: [number, number, number][] = [[136, S2 - 4, 0.1], [136.4, S2 + 0.4, -0.08], [140.5, S2 + 4, 0.05], [140.2, S2 - 1.8, 0.06]];

/** What of it all can be stood on or run into. */
export function waySolids(): BoxDef[] {
  const out: BoxDef[] = [];
  for (const s of [-1, 1]) {
    const [a, b] = [S2 + s * TENDER.near, S2 + s * TENDER.far].sort((p, q) => p - q);
    out.push(box(TENDER.x0, 0, a, TENDER.x1, TENDER.top, b));
    out.push(box(PLANT.x - PLANT.size[0] / 2, 0, S2 + s * PLANT.off - PLANT.size[2] / 2, PLANT.x + PLANT.size[0] / 2, PLANT.size[1], S2 + s * PLANT.off + PLANT.size[2] / 2));
    out.push(box(GANTRY.x - 0.8, 0, S2 + s * GANTRY.half - 0.8, GANTRY.x + 0.8, GANTRY.top, S2 + s * GANTRY.half + 0.8));
  }
  // The arm across the road, and the raised edge behind it.
  out.push(box(TENDER.x1 - 0.1, 0.85, S2 - 6.5, TENDER.x1 + 0.1, 1.15, S2 + 6.5));
  for (const [x, z, yaw] of BLOCKS) out.push({ pos: [x, 0.5, z], size: [0.6, 1, 3], color: '', yaw });
  out.push(box(HOUSE.x0, 0, HOUSE.z0, HOUSE.x1, HOUSE.top, HOUSE.z1));
  const { x0, x1, edge, back, top, roof } = PLATFORM;
  out.push(box(x0, top - 0.45, back, x1, top, edge), box(x0, top, back - 0.1, STAIRS.x1 - 0.1, top + 1.05, back + 0.05), box(x0, roof, back - 0.3, x1, roof + 0.25, edge - 0.5));
  // Stairs up to a landing at the far end.
  const rise = top - curb;
  const run = STAIRS.x1 - STAIRS.x0;
  const [length, pitch, thick] = [Math.hypot(rise, run), Math.atan2(rise, run), 0.4];
  out.push({
    pos: [(STAIRS.x0 + STAIRS.x1) / 2 + (Math.sin(pitch) * thick) / 2, curb + rise / 2 - (Math.cos(pitch) * thick) / 2, (STAIRS.z0 + STAIRS.z1) / 2],
    size: [STAIRS.z1 - STAIRS.z0, thick, length], color: '', yaw: Math.PI / 2, pitch: -pitch,
  });
  out.push(box(STAIRS.x1, top - 0.45, STAIRS.z0, x1, top, back));
  for (const x of postsOf()) out.push(box(x - 0.12, 0, back + 0.1, x + 0.12, roof, back + 0.34));
  return out;
}

const postsOf = (): number[] => Array.from({ length: 6 }, (_, i) => PLATFORM.x0 + 1 + i * 6.4);

const LETTERING: Lettering[] = [
  { text: 'QUARRY STREET', ink: '#ffffff', ground: '#14532d' },
  { text: 'SUBWAY', ink: '#ffffff', ground: '#123a86' },
  { text: 'BRIDGE UP', ink: '#ffb020', ground: '#17181a' },
  { text: 'AGENCY CHECKPOINT', ink: '#b3201a', ground: '#e8ebee' },
  { text: 'NO TRAIN STOPS HERE', ink: '#1a1a1a', ground: '#ffc531' },
  { text: 'ROAD CLOSED', ink: '#1a1a1a', ground: '#ff8a2a' },
  { text: 'STATION CLOSED', ink: '#ffffff', ground: '#b3201a' },
  { text: 'TO TRAINS', ink: '#ffffff', ground: '#14532d' },
];

const BOARDS: Board[] = [
  { text: 2, at: [TENDER.x1 + 0.12, 4.05, S2 - 8.4], right: [0, 1], width: 3.4 },
  { text: 2, at: [TENDER.x1 + 0.12, 4.05, S2 + 8.4], right: [0, 1], width: 3.4 },
  { text: 1, at: [HOUSE.x1 + 0.14, 3.34, (HOUSE.z0 + HOUSE.z1) / 2], right: [0, 1], width: 5.4 },
  { text: 6, at: [HOUSE.x1 + 0.1, 1.5, (HOUSE.z0 + HOUSE.z1) / 2], right: [0, 1], width: 3 },
  { text: 3, at: [GANTRY.x - 0.92, 7.2, S2], right: [0, -1], width: 8.4 },
  { text: 0, at: [118, PLATFORM.top + 2.5, PLATFORM.back + 0.2], right: [-1, 0], width: 4.2 },
  { text: 0, at: [134.6, PLATFORM.top + 2.5, PLATFORM.back + 0.2], right: [-1, 0], width: 4.2 },
  { text: 4, at: [126, PLATFORM.top + 2.5, PLATFORM.back + 0.2], right: [-1, 0], width: 3.6 },
  { text: 7, at: [STAIRS.x0 - 0.1, 3.3, (STAIRS.z0 + STAIRS.z1) / 2], right: [0, -1], width: 2.4 },
  // Side street, at both avenues.
  ...[[0, -1], [0, 1], [A2, -1], [A2, 1]].map(([ax, s]): Board => ({ text: 5, at: [ax + s * (STREETS.avenue + 1.5), 1.25, S2], right: [0, s], width: 3 })),
];

/** What stands still of the four ways. */
function buildWays(): Shape {
  const s = new Shape();
  // The bridge tender's two houses: limestone under a green roof, with windows all round.
  for (const side of [-1, 1]) {
    const mid = S2 + (side * (TENDER.near + TENDER.far)) / 2;
    const [w, d] = [TENDER.x1 - TENDER.x0, TENDER.far - TENDER.near];
    const x = (TENDER.x0 + TENDER.x1) / 2;
    s.paint('#a39a88', 'stone').block([x, TENDER.top / 2, mid], [w, TENDER.top, d], 'yY');
    s.paint('#8b8271', 'stone').block([x, 0.5, mid], [w + 0.3, 1, d + 0.3], 'y').block([x, TENDER.top - 0.15, mid], [w + 0.5, 0.35, d + 0.5]);
    s.paint('#ffe0a6', 'glassware', 'lamp');
    for (const dx of [-1.2, 1.2]) s.block([x + dx, 3.2, mid - side * (d / 2 + 0.01)], [1, 1.3, 0.04]);
    s.paint('#3f6a5c', 'iron');
    const r = [x - w / 2 - 0.4, x + w / 2 + 0.4, mid - d / 2 - 0.4, mid + d / 2 + 0.4];
    const tip: [number, number, number] = [x, TENDER.top + 2.2, mid];
    const y = TENDER.top + 0.02;
    s.face([r[0], y, r[2]], tip, [r[1], y, r[2]]).face([r[1], y, r[2]], tip, [r[1], y, r[3]]).face([r[1], y, r[3]], tip, [r[0], y, r[3]]).face([r[0], y, r[3]], tip, [r[0], y, r[2]]);
  }
  for (let i = 0; i < 13; i++) s.paint(i % 2 ? '#e8e6e0' : '#b3201a', 'paint').block([TENDER.x1, 1, S2 - 6 + i], [0.12, 0.2, 1]);
  s.paint('#ff3b2a', 'glassware', 'lamp');
  for (const z of [-3, 0, 3]) s.block([TENDER.x1 + 0.08, 1.22, S2 + z], [0.16, 0.16, 0.16]);
  // The river behind, between its walls.
  s.paint('#14211f', 'water').box([play.minX - 62, 0.03, S2 - S], [play.minX - 4, 0.05, S2 + S], 'xXyzZ');
  s.paint('#6d675c', 'stone').box([play.minX - 3.6, 0, S2 - S], [play.minX - 2.8, 0.5, S2 + S], 'y');

  // The way down to the subway: granite, and what is left of the tunnel behind the shutter.
  const { x0, x1, z0, z1, top, door, front } = HOUSE;
  const mid = (z0 + z1) / 2;
  s.paint('#54585c', 'stone').box([x0, 0, z0], [front, top, z1], 'y').box([front, 0, z0], [x1, top, mid - door], 'yx').box([front, 0, mid + door], [x1, top, z1], 'yx').box([front, 2.8, mid - door], [x1, top, mid + door], 'x');
  s.paint('#2b2e30', 'iron').box([x0 - 0.3, top, z0 - 0.3], [x1 + 0.5, top + 0.22, z1 + 0.3]);
  s.paint('#123a86', 'paint').box([x1, 2.86, mid - 2.85], [x1 + 0.1, 3.82, mid + 2.85], 'x');
  const rubble: [number, number, number, number][] = [[74, 0.5, -1.7, 1.1], [73.8, 0.45, 0.2, 1], [74.1, 0.4, 1.6, 0.9], [73.2, 1.3, -1, 1.3], [73.2, 1.25, 0.9, 1.2], [72.7, 2.2, -0.2, 1.3], [72.6, 2.1, 1.7, 1], [72.8, 1.9, -2, 1]];
  rubble.forEach(([x, y, z, size], i) => {
    s.paint(i % 3 ? '#77736b' : '#5c5954', 'stone');
    const block = new Shape().paint(i % 3 ? '#77736b' : '#5c5954', 'stone').block([0, 0, 0], [size, size * 0.8, size * 1.2]);
    s.add(block, [x, y, mid + z], i * 1.1);
  });
  // Something to look at on the square: three steel plates that lean on each other.
  const plate = (a: [number, number], b: [number, number], high: number, lean: [number, number]) => {
    const p = (q: [number, number], y: number, t: number): [number, number, number] => [q[0] + lean[0] * t, y, q[1] + lean[1] * t];
    for (const turn of [false, true]) {
      const corners = [p(a, curb, 0), p(a, high, 0.8), p(b, high * 0.8, 1), p(b, curb, 0)] as const;
      if (turn) s.quad(corners[3], corners[2], corners[1], corners[0]);
      else s.quad(...corners);
    }
  };
  s.paint('#8c3b22', 'iron');
  plate([66, 33.4], [69, 34.8], 8.4, [1.4, 0.8]);
  plate([70.4, 33.2], [68.2, 36.4], 6.8, [-0.8, -0.6]);
  plate([66.2, 36.6], [68.4, 32.8], 5.2, [1, -0.4]);

  // The checkpoint: white steel, and machines on either side that hum.
  s.paint('#e4e7ea', 'paint');
  for (const side of [-1, 1]) {
    s.block([GANTRY.x, GANTRY.top / 2, S2 + side * GANTRY.half], [1.6, GANTRY.top, 1.6], 'y');
    s.block([PLANT.x, PLANT.size[1] / 2, S2 + side * PLANT.off], [...PLANT.size], 'y');
  }
  s.block([GANTRY.x, GANTRY.top - 0.7, S2], [1.7, 1.7, GANTRY.half * 2 + 1.7]);
  for (const side of [-1, 1]) {
    s.paint('#b3201a', 'paint').block([GANTRY.x - 0.81, 4.4, S2 + side * GANTRY.half], [0.04, 3, 0.5]);
    s.paint('#ff4436', 'glassware', 'lamp').block([GANTRY.x - 0.84, 6.1, S2 + side * GANTRY.half], [0.06, 0.24, 1.1]);
    s.paint('#26292c', 'iron').tube([PLANT.x, 0.35, S2 + side * PLANT.off], [GANTRY.x, 0.35, S2 + side * GANTRY.half], 0.13, 0.13, 6);
    for (let i = 0; i < 4; i++) s.block([PLANT.x - 0.7 + i * 0.45, PLANT.size[1] + 0.12, S2 + side * PLANT.off], [0.2, 0.26, 1.5]);
  }
  for (const [x, z, yaw] of BLOCKS) {
    const b = new Shape().paint('#b9bab6', 'concrete');
    b.quad([-0.3, 0, -1.5], [-0.12, 1, -1.5], [0.12, 1, -1.5], [0.3, 0, -1.5]).quad([0.3, 0, 1.5], [0.12, 1, 1.5], [-0.12, 1, 1.5], [-0.3, 0, 1.5]);
    b.quad([0.3, 0, -1.5], [0.12, 1, -1.5], [0.12, 1, 1.5], [0.3, 0, 1.5]).quad([-0.3, 0, 1.5], [-0.12, 1, 1.5], [-0.12, 1, -1.5], [-0.3, 0, -1.5]).quad([-0.12, 1, -1.5], [-0.12, 1, 1.5], [0.12, 1, 1.5], [0.12, 1, -1.5]);
    s.add(b, [x, 0, z], yaw);
  }
  // Boards on trestles, where the side street begins on either side of an avenue.
  for (const ax of LOOP.avenues) {
    for (const side of [-1, 1]) {
      const x = ax + side * (STREETS.avenue + 1.6);
      s.paint('#d8d5cc', 'paint').block([x, 1.25, S2], [0.06, 0.6, 3.1]);
      for (const z of [-1.4, 1.4]) s.paint('#c25a1c', 'paint').block([x, 0.65, S2 + z], [0.1, 1.3, 0.1], 'y').block([x, 0.05, S2 + z], [1, 0.1, 0.1], 'y');
    }
  }

  station(s);
  return s;
}

function station(s: Shape): void {
  const { x0, x1, edge, back, top, roof } = PLATFORM;
  s.paint('#5b4c40', 'wood').box([x0, top - 0.12, back], [x1, top, edge]);
  s.paint('#d8a92a', 'paint').box([x0, top, edge - 0.55], [x1, top + 0.012, edge - 0.05], 'yxXzZ');
  s.paint('#3a4542', 'iron').box([x0, top - 0.45, edge - 0.25], [x1, top - 0.12, edge - 0.02]).box([x0, top - 0.45, back], [x1, top - 0.12, back + 0.22]);
  for (const x of postsOf()) {
    s.paint('#3f5a50', 'iron').block([x, roof / 2, back + 0.22], [0.2, roof, 0.2], 'yY').block([x, roof - 0.1, (back + edge) / 2 - 0.2], [0.14, 0.2, edge - back - 0.5]);
    s.block([x, top - 0.6, (back - RAIL.legs) / 2], [0.2, 0.3, -back - RAIL.legs + 1]);
    s.paint('#ffe2b4', 'glassware', 'lamp').block([x + 3.2, roof - 0.14, -5.6], [1.5, 0.06, 0.2]);
  }
  s.paint('#4e5f59', 'iron').box([x0 - 0.3, roof, back - 0.4], [x1 + 0.3, roof + 0.12, edge - 0.5]);
  s.paint('#7a5f34', 'wood').box([x0 - 0.3, roof - 0.35, edge - 0.56], [x1 + 0.3, roof + 0.14, edge - 0.5]);
  // Railing behind, windbreak panels, benches.
  for (const y of [0.5, 1.02]) s.paint('#3f5a50', 'iron').box([x0, top + y - 0.03, back - 0.03], [STAIRS.x1, top + y + 0.03, back + 0.03]);
  for (let x = x0; x <= STAIRS.x1; x += 1.7) s.block([x, top + 0.5, back], [0.06, 1, 0.06], 'yY');
  for (const x of [119, 133]) {
    s.paint('#6a4f35', 'wood').block([x, top + 0.46, back + 0.7], [2.2, 0.08, 0.5]).block([x, top + 0.8, back + 0.46], [2.2, 0.4, 0.06]);
    s.paint('#2b2f31', 'iron');
    for (const dx of [-0.9, 0.9]) s.block([x + dx, top + 0.22, back + 0.7], [0.08, 0.44, 0.44], 'yY');
  }
  // Steps, open at the back, with a rail on either side.
  const n = 40;
  const rise = top - curb;
  for (let i = 0; i < n; i++) {
    const x = STAIRS.x0 + ((i + 0.5) / n) * (STAIRS.x1 - STAIRS.x0);
    s.paint('#5d6562', 'iron').block([x, curb + ((i + 1) / n) * rise - 0.03, (STAIRS.z0 + STAIRS.z1) / 2], [0.36, 0.06, STAIRS.z1 - STAIRS.z0 - 0.1]);
  }
  for (const z of [STAIRS.z0, STAIRS.z1]) {
    s.paint('#3f5a50', 'iron');
    for (const y of [-0.12, 1]) s.tube([STAIRS.x0, curb + y, z], [STAIRS.x1, top + y, z], y < 0 ? 0.13 : 0.035, undefined, 6);
  }
  s.paint('#5b4c40', 'wood').box([STAIRS.x1, top - 0.12, STAIRS.z0], [x1, top, back]);
  s.paint('#3f5a50', 'iron').box([STAIRS.x1, top + 0.97, STAIRS.z0 - 0.03], [x1, top + 1.03, STAIRS.z0 + 0.03]).box([x1 - 0.03, top + 0.97, STAIRS.z0], [x1 + 0.03, top + 1.03, back]);
  for (const x of [STAIRS.x1 + 0.6, x1 - 0.2]) s.block([x, top / 2, STAIRS.z0 + 0.15], [0.2, top, 0.2], 'yY');
  // Cabinets behind the relays.
  for (const [x] of WAYS[3].locks) s.paint('#2f3a44', 'paint').block([x, top + 1.1, back + 0.2], [1.5, 2, 0.5], 'y');
}

/** The half of the bridge on this side, lying flat, from its hinge towards the river. */
function buildLeaf(): Shape {
  const s = new Shape();
  const { length: l, half: w } = BRIDGE;
  s.paint('#3b3d40', 'asphalt').box([-l, -0.1, -w + 1.5], [0, 0, w - 1.5]);
  s.paint('#77746d', 'concrete').box([-l, -0.1, -w], [0, 0.14, -w + 1.5]).box([-l, -0.1, w - 1.5], [0, 0.14, w]);
  s.paint('#c79a32', 'roadpaint');
  for (const z of [-0.16, 0.16]) s.box([-l, 0, z - 0.06], [0, 0.012, z + 0.06], 'y');
  s.paint('#c9c9c4', 'roadpaint');
  for (const z of [-3.6, 3.6]) for (let x = -l + 1; x < -2; x += 6) s.box([x, 0, z - 0.06], [x + 3, 0.012, z + 0.06], 'y');
  s.paint('#6e2f24', 'iron').box([-l, -1.5, -w], [0, -0.1, -w + 0.4]).box([-l, -1.5, w - 0.4], [0, -0.1, w]);
  for (let x = -l + 0.5; x < 0; x += 3.2) s.box([x, -1.1, -w + 0.4], [x + 0.3, -0.1, w - 0.4], 'Y');
  // Trusses on both sides.
  for (const z of [-w + 0.75, w - 0.75]) {
    s.tube([-l + 0.5, 3, z], [-1, 3, z], 0.17, undefined, 4);
    for (let i = 0; i < 8; i++) {
      const x = -1 - i * 3.2;
      s.tube([x, 0, z], [x, 3, z], 0.12, undefined, 4).tube([x, 0, z], [Math.max(-l + 0.5, x - 3.2), 3, z], 0.09, undefined, 4);
    }
  }
  return s;
}

/** The shutter before the subway, closed. */
function buildShutter(): Shape {
  const s = new Shape();
  const mid = (HOUSE.z0 + HOUSE.z1) / 2;
  for (let i = 0; i < 14; i++) s.paint(i % 2 ? '#6b7074' : '#7d8286', 'steel').box([HOUSE.x1 - 0.14, 0.1 + i * 0.193, mid - HOUSE.door], [HOUSE.x1 - 0.06, 0.1 + (i + 1) * 0.193, mid + HOUSE.door], 'x');
  return s;
}

const RED = '#ff3b2a';
const A = STREETS.avenue;

/** Downtown: between the river and the checkpoint. */
export const DOWNTOWN: Place = {
  id: 'downtown',
  name: 'Downtown',
  intro: 'The agency has closed every street. There are four ways out on the map.',
  find: 'Find a way out of downtown',
  between: 'the streets',
  ways: WAYS,
  away: { by: 'train', platform: PLATFORM, mark: [WAYS[3].at[0], PLATFORM.top + 1.4, WAYS[3].at[1]] },
  ledge: PLATFORM,
  alarm: { text: 'The alarm is out. It stops every train for three minutes.', seconds: 180 },
  active: [3, 10],
  mix: { agent: 5, riot: 2, drone: 2, marksman: 1 },
  stock: ['newsbox', 'bin', 'mailbox', 'newsbox'],
  ending: [
    'The doors close on the platform, the guns and the noise.',
    'Downtown slides past at the height of the second floor. Nobody up here looks out of the window.',
    'Then the track dips, and the daylight goes. Between two stations the train stops, and you walk the rest.',
  ],
  next: 'underground',
  map: { rails: [[play.minX, 0, play.maxX, 0]] },
  fittings: {
    still: buildWays,
    moving: [
      {
        name: 'bridge-leaf', way: 'bridge', at: [BRIDGE.pivot, 0.1, S2], shape: buildLeaf,
        // Down with a shudder, and no farther than halfway.
        move(mesh, b, _t, time) {
          const shake = b > 0.9 && b < 1 ? Math.sin(time * 60) * 0.006 : 0;
          mesh.rotation.z = -(BRIDGE.up - (BRIDGE.up - BRIDGE.jam) * Math.min(1, b / 0.9) ** 1.4 + shake);
        },
      },
      {
        name: 'shutter', way: 'tunnel', at: [0, 0, 0], shape: buildShutter,
        move(mesh, s) {
          mesh.scaling.y = 1 - 0.94 * s;
          mesh.position.y = 2.62 * s;
        },
      },
    ],
    fields: [
      ...LOOP.avenues.flatMap((x) => [play.minZ + 0.8, play.maxZ - 0.8].map((z): [number, number, number, number] => [x - A, z, x + A, z])),
      [play.minX + 0.8, -S, play.minX + 0.8, S],
      [play.maxX - 0.8, -S, play.maxX - 0.8, S],
    ],
    front: {
      at: [GANTRY.x, S2 - S, GANTRY.x, S2 + S], way: 'checkpoint',
      // It flickers, goes out, and comes back.
      on: (t) => (t < 0.9 ? Math.sin(t * 46) > 0 : t >= WAYS[2].takes),
    },
    boards: BOARDS,
    lettering: LETTERING,
    shine(out, started, time) {
      const blink = time % 1.1 < 0.6 ? 0.9 : 0.15;
      for (const z of [-3, 0, 3]) out.push({ at: [play.minX + 5.6, 1.25, S2 + z], color: RED, size: 2, strength: blink });
      if (started('station')) out.push({ at: [play.maxX - 3, 9.2, -4.4], color: RED, size: 5, strength: 1 });
    },
  },
};

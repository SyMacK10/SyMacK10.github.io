import { seeded } from '../core/random';
import type { BoxDef, LevelDef } from '../world/LevelDef';
import { RIVER } from './ground';
import { layOutTown, litter, park } from './loop';
import type { Board, Lettering, Line, Place, Way } from './Place';
import type { CityPlan } from './plan';
import { Shape } from './Shape';
import { APART, STREETS, type Grid } from './streets';

const { avenue: A, street: S, curb, curbX } = STREETS;
const A2 = APART.x;
const S2 = APART.z;
/** From quay to quay. */
const LOW = 20;
const HIGH = 72;
const MID = (LOW + HIGH) / 2;

/** Two avenues over the river, and a street along either side of it. */
export const RIVERSIDE: Grid = {
  avenues: [0, A2],
  streets: [0, S2],
  closed: [],
  play: { minX: -46, maxX: A2 + 56, minZ: -46, maxZ: S2 + 46 },
  traffic: 110,
  sparse: 1.5,
  river: [LOW, HIGH],
};
const { play } = RIVERSIDE;

/** The boat at the north quay, its bow to the east. */
const BOAT = { x0: 34, x1: 62, z0: HIGH - 9.4, z1: HIGH - 1.2, deck: 0.16 };
const GANGWAY = { x: 47, half: 1.6 };
/** Stairs to the lower street, in a house of their own on the south quay. */
const DOWN = { x0: 38.6, x1: 45, z0: 11.8, z1: 19, top: 3.9, door: 2.3 };
const DOWN_MID = (DOWN.z0 + DOWN.z1) / 2;
/** The gate across the river. */
const LOCK = { x: 140, house: [132.5, 138, 14.6, 19.2] as const, top: 5.4, leaf: (HIGH - LOW) / 2 };
/** The gantry over the way on to the expressway. */
const TOLL = { z: S2 + 42, half: 12.6, top: 8 };
const TOWERS = [0, A2].flatMap((x) => [[x - 17.2, LOW - 2.9], [x + 17.2, HIGH + 2.9]] as [number, number][]);
const HOUSE = { w: 5.4, d: 4.6, top: 9 };
/** Where the trusses stand, seen from the middle of each bridge. */
const TRUSS = curbX + 0.22;

export const RIVER_WAYS: Way[] = [
  {
    id: 'lowerstreet', name: 'Lower street', at: [DOWN.x1 + 1, DOWN_MID],
    locks: [DOWN.z0 + 0.8, DOWN.z1 - 0.8].map((z) => [DOWN.x1 + 0.22, 1.7, z, Math.PI / 2]),
    guards: [['agent', 52, 10], ['riot', 54, 14], ['agent', 50, 17.5], ['drone', 58, 14]],
    target: 'the shutter', starts: 'The shutter is going up', takes: 2.6,
    lesson: ['The lower street is full', 'Agency trucks, nose to tail, engines off. On every dashboard the same note: river side is ours, lake side is not.'],
    memory: 'Agency trucks fill the lower street.',
    pays: { fragments: 20, pick: true, heal: true },
  },
  {
    id: 'lock', name: 'River lock', at: [LOCK.x - 4, LOW - 6],
    locks: [133.8, 136.7].map((x) => [x, 1.5, LOCK.house[2] - 0.22, Math.PI]),
    guards: [['agent', 128, 9], ['riot', 126, 14], ['marksman', 143, 12], ['agent', 134, 7], ['suppressor', 130, 4]],
    target: 'the lock controls', starts: 'The lock is opening', takes: 5,
    lesson: ['Behind the gate there is a net', 'Nobody swims out of here. But the keeper has a list, and one line on it is not crossed out: tour boat, north quay, clear to pass.'],
    memory: 'A net hangs behind the lock gate. Only the tour boat may pass.',
    pays: { fragments: 35, pick: true },
  },
  {
    id: 'ramp', name: 'Expressway', at: [0, TOLL.z - 4],
    locks: [-1, 1].map((s) => [s * 11.2, 1.35, TOLL.z - 5.22, Math.PI]),
    guards: [['riot', -3, TOLL.z - 9], ['riot', 3, TOLL.z - 9], ['agent', 0, TOLL.z - 12], ['marksman', 5, TOLL.z - 3], ['agent', -5, TOLL.z - 14], ['suppressor', -2, TOLL.z - 5]],
    target: 'the generators', starts: 'The field is failing', takes: 3.4,
    lesson: ['The field feeds itself', 'The same as at the checkpoint. Whoever built it knew what you can do before you did.'],
    memory: 'The field at the ramp comes back.',
    pays: { fragments: 45, pick: true },
  },
  {
    id: 'boat', name: 'Tour boat', at: [GANGWAY.x, HIGH + 2],
    locks: [39.5, 56].map((x) => [x, 1.25, HIGH + 1.2, 0]),
    guards: [['agent', 42, HIGH + 6], ['agent', 53, HIGH + 9], ['riot', 47, HIGH + 7], ['marksman', 62, HIGH + 5], ['drone', 36, HIGH + 8], ['riot', 38, HIGH + 6], ['suppressor', 50, HIGH + 5], ['marksman', 30, HIGH + 6]],
    target: 'the moorings', starts: 'The engines are warming up', takes: 26,
    lesson: ['It is casting off', 'Get on board. It does not wait.'],
    memory: 'Without its moorings the tour boat leaves, and the lock lets it through. An alarm anywhere else keeps it at the quay.',
  },
];

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): BoxDef => ({
  pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  size: [x1 - x0, y1 - y0, z1 - z0],
  color: '',
});
const PLANT = { off: 11.2, z: TOLL.z - 4, size: [2, 2.3, 2] as const };
/** Gaps in the railing along the quays: where a bridge begins, and at the boat. */
const RAILS: [number, number, number][] = [
  ...[[play.minX - 30, -A], [A, A2 - A], [A2 + A, LOCK.x - 1]].map(([a, b]): [number, number, number] => [a, b, LOW - 0.3]),
  ...[[play.minX - 30, -A], [A, GANGWAY.x - GANGWAY.half], [GANGWAY.x + GANGWAY.half, A2 - A], [A2 + A, LOCK.x - 1]].map(([a, b]): [number, number, number] => [a, b, HIGH + 0.3]),
];

function solids(): BoxDef[] {
  const out: BoxDef[] = [];
  for (const ax of [0, A2]) {
    for (const s of [-1, 1]) {
      // The edge of the deck, and the foot of the truss beside the road.
      out.push(box(ax + s * (A - 0.12) - 0.08, 0, LOW, ax + s * (A - 0.12) + 0.08, 1.15, HIGH));
      const x = ax + s * TRUSS;
      out.push(box(x - 0.16, 0, LOW + 3, x + 0.16, 0.95, HIGH - 3));
      for (let z = LOW + 3; z <= HIGH - 3 + 0.1; z += 9.2) out.push(box(x - 0.16, 0, z - 0.16, x + 0.16, 4.4, z + 0.16));
      out.push(box(x - 0.18, 4.2, LOW + 3, x + 0.18, 4.6, HIGH - 3));
    }
  }
  for (const [x, z] of TOWERS) out.push(box(x - HOUSE.w / 2, -5, z - HOUSE.d / 2, x + HOUSE.w / 2, HOUSE.top, z + HOUSE.d / 2));
  for (const [a, b, z] of RAILS) if (b > play.minX) out.push(box(Math.max(a, play.minX), 0, z - 0.06, b, 1.15, z + 0.06));
  out.push(box(DOWN.x0, 0, DOWN.z0, DOWN.x1, DOWN.top, DOWN.z1));
  const [a, b, c, d] = LOCK.house;
  out.push(box(a, 0, c, b, LOCK.top, d));
  for (const z of [LOW - 1.2, HIGH + 1.2]) out.push(box(LOCK.x - 1.5, -6, z - 1.6, LOCK.x + 1.5, 2.6, z + 1.6));
  out.push(box(LOCK.x - 0.5, -6, LOW, LOCK.x + 0.5, 1.2, HIGH));
  for (const s of [-1, 1]) {
    out.push(box(s * TOLL.half - 0.8, 0, TOLL.z - 0.8, s * TOLL.half + 0.8, TOLL.top, TOLL.z + 0.8));
    out.push(box(s * PLANT.off - 1, 0, PLANT.z - 1, s * PLANT.off + 1, PLANT.size[1], PLANT.z + 1));
  }
  // The boat: its deck, the rail on the river side, and the cabin aft.
  const { x0, x1, z0, z1, deck } = BOAT;
  out.push(box(x0, -3, z0, x1, deck, z1), box(x0, deck, z0 - 0.06, x1, deck + 1.1, z0 + 0.06), box(x0 - 0.06, deck, z0, x0 + 0.06, deck + 1.1, z1), box(x1 - 0.06, deck, z0, x1 + 0.06, deck + 1.1, z1));
  out.push(box(x0 + 1.5, deck, z0 + 1.3, x0 + 9.5, deck + 2.7, z1 - 1.3));
  out.push(box(GANGWAY.x - GANGWAY.half, -0.2, BOAT.z1 - 0.2, GANGWAY.x + GANGWAY.half, curb, HIGH + 0.2));
  for (const s of [-1, 1]) out.push(box(Math.min(GANGWAY.x + s * GANGWAY.half, s < 0 ? x0 : x1), deck, z1 - 0.06, Math.max(GANGWAY.x + s * GANGWAY.half, s < 0 ? x0 : x1), deck + 1.1, z1 + 0.06));
  return out;
}

const STEEL = '#6e2f24';
const DARK = '#4b2019';
const STONE = '#a39a88';
const GREEN = '#3f6a5c';

/** One of the bridges: two trusses, deep girders below, and a railing on either side. */
function bridge(s: Shape, ax: number, near: boolean): void {
  const [z0, z1] = [LOW + 3, HIGH - 3];
  const panel = (z1 - z0) / (near ? 10 : 5);
  for (const side of [-1, 1]) {
    const x = ax + side * TRUSS;
    // Higher over the piers than in the middle, as where the two leaves meet.
    const high = (z: number) => 3.4 + 2.4 * Math.abs((z - MID) / (MID - z0)) ** 1.6;
    s.paint(STEEL, 'iron').box([x - 0.19, curb, z0], [x + 0.19, 0.62, z1], 'y');
    for (let i = 0; i < (near ? 10 : 5); i++) {
      const [a, b] = [z0 + i * panel, z0 + (i + 1) * panel];
      const [p, q] = [high(a), high(b)];
      s.paint(STEEL, 'iron');
      s.quad([x + 0.19, p, a], [x + 0.19, p + 0.42, a], [x + 0.19, q + 0.42, b], [x + 0.19, q, b]).quad([x - 0.19, q, b], [x - 0.19, q + 0.42, b], [x - 0.19, p + 0.42, a], [x - 0.19, p, a]);
      s.quad([x - 0.19, p + 0.42, a], [x - 0.19, q + 0.42, b], [x + 0.19, q + 0.42, b], [x + 0.19, p + 0.42, a]).quad([x - 0.19, q, b], [x - 0.19, p, a], [x + 0.19, p, a], [x + 0.19, q, b]);
      s.box([x - 0.15, 0.6, a - 0.15], [x + 0.15, p + 0.1, a + 0.15], 'yY');
      const flip = a < MID - 0.1;
      const [from, to] = flip ? [[x, 0.55, b], [x, p + 0.1, a]] : [[x, 0.55, a], [x, q + 0.1, b]];
      s.paint(DARK, 'iron').tube(from as [number, number, number], to as [number, number, number], 0.12, 0.12, 4);
    }
    s.paint(STEEL, 'iron').box([x - 0.15, 0.6, z1 - 0.15], [x + 0.15, high(z1) + 0.2, z1 + 0.15], 'yY');
    // The edge of the deck from outside, and what holds it up.
    const edge = ax + side * A;
    s.paint(STEEL, 'iron').box([edge - 0.15, -2, LOW - 0.5], [edge + 0.05, curb + 0.04, HIGH + 0.5]);
    s.paint(DARK, 'iron').box([edge - 0.35, -2.1, LOW - 0.5], [edge + 0.15, -1.95, HIGH + 0.5]);
    for (const y of [0.6, 1.12]) s.paint(GREEN, 'iron').box([ax + side * (A - 0.12) - 0.03, curb + y - 0.03, LOW], [ax + side * (A - 0.12) + 0.03, curb + y + 0.03, HIGH], 'zZ');
    for (let z = LOW; z < HIGH; z += near ? 1.3 : 5.2) s.block([ax + side * (A - 0.12), curb + 0.56, z], [0.05, 1.1, 0.05], 'yY');
  }
  s.paint(DARK, 'iron');
  for (const x of [-8, -2.7, 2.7, 8]) s.box([ax + x - 0.2, -1.7, LOW], [ax + x + 0.2, -0.05, HIGH], 'YzZ');
  s.paint('#55524b', 'concrete').box([ax - A, -0.16, LOW], [ax + A, -0.02, HIGH], 'YxXzZ');
}

/** A bridge tender's house: limestone on the quay wall, windows all round, under a green roof. */
function house(s: Shape, x: number, z: number): void {
  const { w, d, top } = HOUSE;
  s.paint(STONE, 'stone').block([x, top / 2 - 2.5, z], [w, top + 5, d], 'yY');
  s.paint('#8b8271', 'stone').block([x, 0.5, z], [w + 0.3, 1, d + 0.3], 'y').block([x, 4.6, z], [w + 0.3, 0.3, d + 0.3]).block([x, top - 0.15, z], [w + 0.7, 0.4, d + 0.7]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.paint('#b0a794', 'stone').block([x + sx * (w / 2 - 0.25), 5 + (top - 5) / 2 - 0.2, z + sz * (d / 2 - 0.25)], [0.62, top - 5.2, 0.62], 'yY');
  s.paint('#ffe0a6', 'glassware', 'lamp');
  for (const sz of [-1, 1]) for (const dx of [-1.15, 1.15]) s.block([x + dx, 6.6, z + sz * (d / 2 + 0.01)], [1.3, 2, 0.04]);
  for (const sx of [-1, 1]) for (const dz of [-0.9, 0.9]) s.block([x + sx * (w / 2 + 0.01), 6.6, z + dz], [0.04, 2, 1.2]);
  s.paint('#3a3632', 'iron');
  for (const sz of [-1, 1]) s.block([x, 1.4, z + sz * (d / 2 + 0.02)], [1, 2.3, 0.05], 'y');
  s.paint(GREEN, 'iron');
  const [a, b, c, e] = [x - w / 2 - 0.5, x + w / 2 + 0.5, z - d / 2 - 0.5, z + d / 2 + 0.5];
  const [i, j, k, l] = [x - w / 4, x + w / 4, z - d / 4, z + d / 4];
  const [y, t] = [top + 0.05, top + 2.6];
  s.quad([a, y, c], [i, t, k], [j, t, k], [b, y, c]).quad([b, y, c], [j, t, k], [j, t, l], [b, y, e]).quad([b, y, e], [j, t, l], [i, t, l], [a, y, e]).quad([a, y, e], [i, t, l], [i, t, k], [a, y, c]);
  s.box([i, t - 0.02, k], [j, t + 0.3, l], 'y').tube([x, t + 0.3, z], [x, t + 2.4, z], 0.07, 0.03, 5);
}

function boat(s: Shape): void {
  const { x0, x1, z0, z1, deck } = BOAT;
  const mid = (z0 + z1) / 2;
  // The hull, with a bow that comes to a point.
  const low = RIVER - 0.3;
  const bow = x1 + 6.5;
  const hull = (y0: number, y1: number, hex: string, inset: number) => {
    s.paint(hex, 'carpaint');
    const [a, b] = [z0 + inset, z1 - inset];
    s.quad([x0, y0, a], [x0, y1, z0], [x1, y1, z0], [x1, y0, a]).quad([x1, y0, b], [x1, y1, z1], [x0, y1, z1], [x0, y0, b]);
    s.quad([x0, y0, b], [x0, y1, z1], [x0, y1, z0], [x0, y0, a]);
    s.quad([x1, y0, a], [x1, y1, z0], [bow, y1 + 0.3, mid], [bow - 1.6, y0, mid]).quad([bow - 1.6, y0, mid], [bow, y1 + 0.3, mid], [x1, y1, z1], [x1, y0, b]);
  };
  hull(low, -1.3, '#14304d', 0.9);
  hull(-1.3, deck - 0.02, '#e9ebe8', 0);
  s.paint('#1d3a5c', 'paint').box([x0 - 0.05, -0.55, z0 - 0.05], [x1, -0.3, z1 + 0.05], 'X');
  s.paint('#8f7a5c', 'wood').box([x0, deck - 0.06, z0], [x1, deck, z1], 'y').face([x1, deck, z0], [x1, deck, z1], [bow - 0.3, deck + 0.2, mid]);
  // Rows of windows below.
  s.paint('#f0d9a0', 'glassware', 'lamp');
  for (let x = x0 + 2; x < x1 - 2; x += 2.2) for (const z of [z0 - 0.02, z1 + 0.02]) s.block([x, -1, z], [1.5, 0.5, 0.05]);
  // The cabin and the bridge on top of it.
  const [a, b] = [z0 + 1.3, z1 - 1.3];
  s.paint('#e9ebe8', 'paint').box([x0 + 1.5, deck, a], [x0 + 9.5, deck + 2.7, b], 'y').box([x0 + 1.2, deck + 2.7, a - 0.4], [x0 + 10, deck + 2.9, b + 0.4]).box([x0 + 5.6, deck + 2.9, mid - 1.6], [x0 + 8.6, deck + 5, mid + 1.6], 'y').box([x0 + 5.3, deck + 5, mid - 1.9], [x0 + 9, deck + 5.16, mid + 1.9]);
  s.paint('#1a2326', 'carglass').box([x0 + 9.49, deck + 1, a + 0.4], [x0 + 9.53, deck + 2.3, b - 0.4], 'x').box([x0 + 8.59, deck + 3.7, mid - 1.4], [x0 + 8.63, deck + 4.7, mid + 1.4], 'x');
  for (const z of [a - 0.01, b + 0.01]) for (let i = 0; i < 4; i++) s.block([x0 + 2.6 + i * 1.9, deck + 1.6, z], [1.4, 1.1, 0.03]);
  s.paint('#b3201a', 'paint').tube([x0 + 3.4, deck + 2.9, mid], [x0 + 3.2, deck + 5.2, mid], 0.62, 0.55, 12).paint('#14304d', 'paint').tube([x0 + 3.2, deck + 5.2, mid], [x0 + 3.15, deck + 5.7, mid], 0.57, 0.54, 12);
  // Benches on deck.
  for (let x = x0 + 12.5; x < x1 - 2.5; x += 2.4) {
    if (Math.abs(x - GANGWAY.x) < 2.2) continue;
    s.paint('#b98a3c', 'wood').block([x, deck + 0.44, z0 + 2], [0.5, 0.06, 2.6]).block([x - 0.24, deck + 0.72, z0 + 2], [0.06, 0.4, 2.6]);
    s.paint('#c9cccd', 'steel').block([x, deck + 0.2, z0 + 1], [0.4, 0.42, 0.06], 'yY').block([x, deck + 0.2, z0 + 3], [0.4, 0.42, 0.06], 'yY');
  }
  s.paint('#e4e7ea', 'paint');
  for (const y of [0.55, 1.08]) {
    s.box([x0, deck + y - 0.025, z0 - 0.025], [x1, deck + y + 0.025, z0 + 0.025]).box([x1 - 0.025, deck + y - 0.025, z0], [x1 + 0.025, deck + y + 0.025, z1]).box([x0 - 0.025, deck + y - 0.025, z0], [x0 + 0.025, deck + y + 0.025, z1]);
    s.box([x0, deck + y - 0.025, z1 - 0.025], [GANGWAY.x - GANGWAY.half, deck + y + 0.025, z1 + 0.025]).box([GANGWAY.x + GANGWAY.half, deck + y - 0.025, z1 - 0.025], [x1, deck + y + 0.025, z1 + 0.025]);
  }
  for (let x = x0; x <= x1 + 0.1; x += 2) {
    s.block([x, deck + 0.54, z0], [0.05, 1.08, 0.05], 'yY');
    if (Math.abs(x - GANGWAY.x) > GANGWAY.half) s.block([x, deck + 0.54, z1], [0.05, 1.08, 0.05], 'yY');
  }
  s.paint('#5c6064', 'steel').box([GANGWAY.x - GANGWAY.half, curb - 0.08, z1 - 0.3], [GANGWAY.x + GANGWAY.half, curb + 0.01, HIGH + 0.5]);
  for (const side of [-1, 1]) s.paint('#d8a92a', 'paint').box([GANGWAY.x + side * GANGWAY.half - 0.03, curb, z1], [GANGWAY.x + side * GANGWAY.half + 0.03, curb + 1.05, HIGH + 0.2]);
}

/** Everything at the river that stands still and throws a shadow. */
function still(): Shape {
  const s = new Shape();
  for (const x of [0, A2]) bridge(s, x, true);
  for (const [x, z] of TOWERS) house(s, x, z);
  boat(s);
  // Railing and benches along the quays.
  for (const [a, b, z] of RAILS) {
    for (const y of [0.6, 1.12]) s.paint(GREEN, 'iron').box([a, curb + y - 0.03, z - 0.03], [b, curb + y + 0.03, z + 0.03]);
    for (let x = a; x < b; x += 1.9) s.block([x, curb + 0.56, z], [0.05, 1.12, 0.05], 'yY');
    s.paint('#a8a294', 'stone').box([a, curb - 0.3, z < MID ? z - 0.2 : z - 0.35], [b, curb + 0.1, z < MID ? z + 0.35 : z + 0.2]);
  }
  // Winches that the boat hangs on.
  for (const [x, , z] of RIVER_WAYS[3].locks) {
    s.paint('#2f3336', 'iron').block([x, 0.75, z - 0.5], [1.5, 1.3, 0.55], 'y').tube([x - 0.5, 1.5, z - 0.5], [x + 0.5, 1.5, z - 0.5], 0.28, 0.28, 10);
    s.paint('#b9a779', 'cloth').tube([x, 1.5, z - 0.5], [x + 2, -0.2, BOAT.z1], 0.05, 0.05, 5);
  }

  // Down to the lower street.
  const { x0, x1, z0, z1, top, door } = DOWN;
  const front = x1 - 2.8;
  s.paint('#54585c', 'stone').box([x0, 0, z0], [front, top, z1], 'y').box([front, 0, z0], [x1, top, DOWN_MID - door], 'yx').box([front, 0, DOWN_MID + door], [x1, top, z1], 'yx').box([front, 2.8, DOWN_MID - door], [x1, top, DOWN_MID + door], 'x');
  s.paint('#2b2e30', 'iron').box([x0 - 0.3, top, z0 - 0.3], [x1 + 0.5, top + 0.22, z1 + 0.3]);
  // The backs of trucks, as far as one can see.
  s.paint('#1c2024', 'carpaint').box([front, 0.5, DOWN_MID - 1.3], [front + 0.9, 2.7, DOWN_MID + 1.3], 'x');
  s.paint('#8d9196', 'steel').box([front + 0.9, 0.6, DOWN_MID - 1.2], [front + 0.94, 2.6, DOWN_MID - 0.04], 'x').box([front + 0.9, 0.6, DOWN_MID + 0.04], [front + 0.94, 2.6, DOWN_MID + 1.2], 'x');
  s.paint('#ff3b2a', 'glassware', 'lamp').block([front + 0.95, 0.75, DOWN_MID - 1.05], [0.05, 0.14, 0.3]).block([front + 0.95, 0.75, DOWN_MID + 1.05], [0.05, 0.14, 0.3]);

  // The lock: piers, and the keeper's house.
  for (const z of [LOW - 1.2, HIGH + 1.2]) {
    s.paint('#8a857a', 'concrete').box([LOCK.x - 1.5, -6, z - 1.6], [LOCK.x + 1.5, 2.6, z + 1.6], 'y');
    s.paint('#d8a92a', 'paint').box([LOCK.x - 1.55, 2.3, z - 1.65], [LOCK.x + 1.55, 2.62, z + 1.65]);
  }
  const [a, b, c, d] = LOCK.house;
  s.paint('#7b4b3a', 'stone').box([a, 0, c], [b, LOCK.top, d], 'y').paint('#3c4043', 'iron').box([a - 0.4, LOCK.top, c - 0.4], [b + 0.4, LOCK.top + 0.3, d + 0.4]);
  s.paint('#ffe0a6', 'glassware', 'lamp').block([(a + b) / 2, 3.5, c - 0.02], [4, 1.3, 0.05]);
  s.paint('#2b2e30', 'iron').block([(a + b) / 2, 3.5, c - 0.04], [0.08, 1.4, 0.06]).block([(a + b) / 2, 2.8, c - 0.06], [4.3, 0.12, 0.2]);
  for (const [x] of RIVER_WAYS[1].locks) s.paint('#2f3a44', 'paint').block([x, 1.25, c - 0.02], [1.5, 2, 0.1]);

  // The gantry at the ramp, and the machines on either side of it.
  s.paint('#e4e7ea', 'paint');
  for (const side of [-1, 1]) {
    s.block([side * TOLL.half, TOLL.top / 2, TOLL.z], [1.6, TOLL.top, 1.6], 'y').block([side * PLANT.off, PLANT.size[1] / 2, PLANT.z], [...PLANT.size], 'y');
  }
  s.block([0, TOLL.top - 0.7, TOLL.z], [TOLL.half * 2 + 1.7, 1.7, 1.7]);
  for (const side of [-1, 1]) {
    s.paint('#b3201a', 'paint').block([side * TOLL.half, 4.4, TOLL.z - 0.81], [0.5, 3, 0.04]);
    s.paint('#ff4436', 'glassware', 'lamp').block([side * TOLL.half, 6.1, TOLL.z - 0.84], [1.1, 0.24, 0.06]);
    s.paint('#26292c', 'iron').tube([side * PLANT.off, 0.35, PLANT.z], [side * TOLL.half, 0.35, TOLL.z], 0.13, 0.13, 6);
    for (let i = 0; i < 4; i++) s.block([side * PLANT.off - 0.7 + i * 0.45, PLANT.size[1] + 0.12, PLANT.z], [0.2, 0.26, 1.5]);
  }
  return s;
}

/** More bridges up and down the river, which nobody gets to. */
function beyond(): Shape {
  const s = new Shape();
  for (const x of [-A2, A2 * 2]) bridge(s, x, false);
  // Barges along the wall.
  for (const [x, z] of [[-70, LOW + 5], [168, HIGH - 6]]) {
    s.paint('#4a3b33', 'iron').box([x - 17, RIVER - 0.2, z - 4], [x + 17, RIVER + 1.6, z + 4], 'y');
    for (let i = 0; i < 4; i++) s.paint(['#6b5d4a', '#54504a'][i % 2], 'earth').tube([x - 12 + i * 8, RIVER + 1.2, z], [x - 12 + i * 8, RIVER + 3.4, z], 3.6, 0.5, 8);
  }
  return s;
}

function shutter(): Shape {
  const s = new Shape();
  for (let i = 0; i < 14; i++) s.paint(i % 2 ? '#6b7074' : '#7d8286', 'steel').box([DOWN.x1 - 0.14, 0.1 + i * 0.193, DOWN_MID - DOWN.door], [DOWN.x1 - 0.06, 0.1 + (i + 1) * 0.193, DOWN_MID + DOWN.door], 'x');
  return s;
}

/** Half of the gate across the river, seen from its hinge. */
function leaf(way: 1 | -1): Shape {
  const s = new Shape();
  const at = (z: number) => z * way;
  const [a, b] = [at(0.2), at(LOCK.leaf)].sort((p, q) => p - q);
  s.paint('#3c5248', 'iron').box([-0.25, RIVER - 0.6, a], [0.25, 1.2, b]);
  for (let i = 0; i < 9; i++) s.paint('#2c3d35', 'iron').block([-0.34, -2, at(1.6 + i * 2.9)], [0.2, 6.2, 0.26], 'X').block([0.34, -2, at(1.6 + i * 2.9)], [0.2, 6.2, 0.26], 'x');
  for (const y of [-3.6, -1.4, 0.7]) s.box([-0.42, y - 0.14, a], [0.42, y + 0.14, b]);
  return s;
}

const LETTERING: Lettering[] = [
  { text: 'RIVER TOURS', ink: '#ffffff', ground: '#14304d' },
  { text: 'LOWER STREET', ink: '#ffffff', ground: '#14532d' },
  { text: 'LOCK CLOSED', ink: '#1a1a1a', ground: '#ffc531' },
  { text: 'EXPRESSWAY  AGENCY ONLY', ink: '#b3201a', ground: '#e8ebee' },
];
const BOARDS: Board[] = [
  { text: 1, at: [DOWN.x1 + 0.14, 3.34, DOWN_MID], right: [0, 1], width: 5.2 },
  { text: 2, at: [(LOCK.house[0] + LOCK.house[1]) / 2, 4.75, LOCK.house[2] - 0.08], right: [1, 0], width: 4.4 },
  { text: 3, at: [0, 7.2, TOLL.z - 0.92], right: [1, 0], width: 9 },
  { text: 0, at: [BOAT.x0 + 5.6, BOAT.deck + 2.25, BOAT.z1 - 1.27], right: [-1, 0], width: 5 },
  { text: 0, at: [GANGWAY.x + 2.6, 2.7, HIGH + 0.6], right: [-1, 0], width: 2.6 },
];
const RED = '#ff3b2a';

/** The last part of the day: over the river, or along it. */
export const BRIDGES: Place = {
  id: 'river',
  name: 'The bridges',
  intro: 'The far side of the river is the edge of the city. There are four ways out on the map.',
  find: 'Find a way out of the city',
  between: 'the quays',
  ways: RIVER_WAYS,
  away: {
    by: 'foot', from: [BOAT.x0, -0.5, BOAT.z0 - 0.5], to: [BOAT.x1, 9, BOAT.z1 - 0.4], mark: [GANGWAY.x, 1.9, BOAT.z1 - 2],
    go: 'Get on the boat', sealed: 'The harbour is shut',
  },
  alarm: { text: 'The alarm is out. It shuts the harbour for a minute.', seconds: 60 },
  active: [5, 13],
  mix: { agent: 4, riot: 3, drone: 2, marksman: 2, suppressor: 1 },
  stock: ['newsbox', 'bin', 'mailbox', 'newsbox'],
  boss: 'warden',
  ending: [
    'The boat slips under one bridge after another. Nobody on them looks down.',
    'The lock opens, the net sinks, and then there is only the lake.',
    'Behind you the city gets smaller. For the first time the day goes on.',
  ],
  // Interrupted where the bridges are.
  map: { water: [[play.minX, LOW, -A, HIGH], [A, LOW, A2 - A, HIGH], [A2 + A, LOW, play.maxX, HIGH]] },
  fittings: {
    still,
    moving: [
      {
        name: 'shutter', way: 'lowerstreet', at: [0, 0, 0], shape: shutter,
        move(mesh, s) {
          mesh.scaling.y = 1 - 0.94 * s;
          mesh.position.y = 2.62 * s;
        },
      },
      { name: 'lock-south', way: 'lock', at: [LOCK.x, 0, LOW], shape: () => leaf(1), move: (mesh, s) => (mesh.rotation.y = -1.15 * s) },
      { name: 'lock-north', way: 'lock', at: [LOCK.x, 0, HIGH], shape: () => leaf(-1), move: (mesh, s) => (mesh.rotation.y = 1.15 * s) },
    ],
    fields: [
      ...[0, A2].map((x): Line => [x - A, play.minZ + 0.8, x + A, play.minZ + 0.8]),
      [A2 - A, play.maxZ - 0.8, A2 + A, play.maxZ - 0.8],
      ...[play.minX + 0.8, play.maxX - 0.8].flatMap((x): Line[] => [[x, -S, x, LOW], [x, HIGH, x, S2 + S]]),
    ],
    front: { at: [-A, TOLL.z, A, TOLL.z], way: 'ramp', on: (t) => (t < 0.9 ? Math.sin(t * 46) > 0 : t >= 3.4) },
    boards: BOARDS,
    lettering: LETTERING,
    shine(out, started, time) {
      const { x0, x1, z0, z1, deck } = BOAT;
      const mid = (z0 + z1) / 2;
      const on = started('boat');
      for (const [x, z] of [[x0 + 9.7, mid - 2], [x0 + 9.7, mid + 2], [x1, mid]]) out.push({ at: [x, deck + 2.5, z], color: '#ffe2b4', size: on ? 6 : 3.6, strength: on ? 0.9 : 0.5 });
      if (on) out.push({ at: [x0 + 7, deck + 5.6, mid], color: '#2dffb0', size: 5, strength: time % 1.2 < 0.6 ? 1 : 0.2 });
      for (const z of [LOW - 1.2, HIGH + 1.2]) out.push({ at: [LOCK.x, 3, z], color: started('lock') ? '#2dffb0' : RED, size: 3.4, strength: time % 1.4 < 0.7 ? 0.9 : 0.25 });
      for (const ax of [0, A2]) for (const side of [-1, 1]) for (const z of [LOW + 3, HIGH - 3]) out.push({ at: [ax + side * TRUSS, 6.5, z], color: '#ffcf8c', size: 2.6, strength: 0.6 });
    },
  },
};

/** Where more of them land: on the streets and the bridges, never in the water. */
function drops(): [number, number][] {
  const out: [number, number][] = [];
  for (const x of [0, A2]) for (let z = play.minZ + 8; z < play.maxZ - 12; z += 13) for (const s of [-3.4, 3.4]) out.push([x + s, z]);
  for (const z of [0, S2]) for (let x = play.minX + 10; x < play.maxX - 8; x += 13) out.push([x, z + (x % 2 ? 2 : -2)]);
  return out;
}

const AT_WAYS = [[52, 12], [57, 9], [48, 17.6], [128, 8], [124, 12.5], [143, 8], [-8, TOLL.z - 11], [8, TOLL.z - 13], [-9.6, TOLL.z - 18], [9.6, TOLL.z - 19], [38, HIGH + 5], [50, HIGH + 4], [57.5, HIGH + 6], [64, HIGH + 4], [33, HIGH + 7]] as const;

/** The same every day. */
export const layOutRiver = (): LevelDef & { city: CityPlan } =>
  layOutTown({
    theme: 'river',
    grid: RIVERSIDE,
    place: BRIDGES,
    busy: () => false,
    solids: solids(),
    props: litter(RIVERSIDE, seeded(1847), AT_WAYS),
    guards: [['agent', -4, 2], ['riot', 3, 6], ['agent', 8, 12], ['agent', -9, 14]],
    drops: drops(),
    parked: park(RIVERSIDE, seeded(1925)),
    seed: 1889,
    start: [3.6, 0.95, -34],
    built: () => ({ solid: new Shape(), rest: beyond(), glows: [] }),
  });

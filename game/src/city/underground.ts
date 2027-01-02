import { seeded } from '../core/random';
import type { BoxDef, LevelDef } from '../world/LevelDef';
import type { Glow } from './dressing';
import { railcar } from './models';
import type { Board, Lettering, Place, Way } from './Place';
import type { Built, CityPlan } from './plan';
import type { Rails } from './Railway';
import { along, Rooms, solid, type Lamp, type Room } from './rooms';
import { Shape } from './Shape';
import { nowhere } from './streets';

const play = { minX: -72, maxX: 72, minZ: -34, maxZ: 34 };
/** The ceiling, and the bed of the tracks. */
const TOP = 6.4;
const BED = -1.2;
/** Both platforms, as far as their edges, and the walls behind the tracks. */
const INNER = 12;
const EDGE = 24;
const OUTER = 32;
/** The line goes on in the dark this far. */
const FAR = 130;
/** The gate across the tunnel of the line that is closed. */
const GATE = { x: -62, rise: 4.9 };
const DOOR = 3.3;
/** What is poured into the stairs to the street. */
const POURED = 56.6;
const STAIRS = { x0: 50.8, x1: 59.4, rise: 4.2, half: 4 };
const PUMPS = { x0: -57, x1: -50, half: 3.2 };
const SLOPES = [-40, 46];

const FLOOR = '#8d8b84';
const ROOMS: Room[] = [
  { at: [play.minX, INNER, play.maxX, EDGE], floor: 0, color: FLOOR, kind: 'walk' },
  { at: [-FAR, EDGE, FAR, OUTER], floor: BED, color: '#4a4643', kind: 'gravel' },
  { at: [GATE.x, -EDGE, play.maxX, -INNER], floor: 0, color: FLOOR, kind: 'walk' },
  { at: [-FAR, -OUTER, FAR, -EDGE], floor: BED, color: '#4a4643', kind: 'gravel' },
  { at: [-50, -INNER, -42, INNER], floor: 0, color: FLOOR, kind: 'walk' },
  { at: [-16, -INNER, 16, INNER], floor: 0, color: FLOOR, kind: 'walk' },
  { at: [42, -INNER, 50, INNER], floor: 0, color: FLOOR, kind: 'walk' },
  { at: [PUMPS.x0, -PUMPS.half, PUMPS.x1, PUMPS.half], floor: 0, color: '#6f6d68', kind: 'gravel' },
  { at: [50, -STAIRS.half, 64, STAIRS.half], floor: 0, color: FLOOR, kind: 'walk' },
];
const rooms = new Rooms(ROOMS, TOP);

const COLUMNS = along(-66, 66, 6);
const LAMPS: Lamp[] = [
  // A few have gone out.
  ...along(-66, 66, 6).flatMap((x, i): Lamp[] => [
    ...(i % 7 === 3 ? [] : [[x + 3, 4.9, 18, 1.5]] as Lamp[]),
    ...(i % 5 === 1 || x + 3 < GATE.x ? [] : [[x + 3, 4.9, -18, i % 9 === 4 ? 0.7 : 1.2, 'warm']] as Lamp[]),
  ]),
  ...along(-120, 120, 12).map((x): Lamp => [x, 4.4, 31.6, 0.55, 'warm']),
  ...along(-54, 120, 18).map((x): Lamp => [x, 4.4, -31.6, 0.4, 'warm']),
  ...along(-104, -68, 12).map((x): Lamp => [x, 3.6, -31.6, 0.7]),
  ...[-46, 46].flatMap((x) => [-8, 0, 8].map((z): Lamp => [x, 4.9, z, 1.1])),
  ...[-10, 0, 10].flatMap((x) => [-7.5, 0, 7.5].map((z): Lamp => [x, 4.9, z, x === 0 ? 1.5 : 1.1, 'warm'])),
  [-54, 3.2, 0, 0.9, 'red'],
  [53.5, 4.4, 0, 1, 'warm'],
  [67, 3.6, 18, 0.9, 'red'],
  [-60, 3.6, -14, 0.8, 'red'],
];

export const UNDERGROUND_WAYS: Way[] = [
  {
    id: 'stairs', name: 'Stairs to the street', at: [46, 0],
    locks: [-5.8, 5.8].map((z) => [49.78, 1.7, z, -Math.PI / 2]),
    guards: [['agent', 44.5, -8], ['riot', 46, 2], ['agent', 47.5, 8.5], ['agent', 44, 5]],
    target: 'the grille', starts: 'The grille is going up', takes: 3,
    bar: solid(50, 0, -STAIRS.half, 50.7, DOOR, STAIRS.half),
    lesson: ['They have poured concrete down the stairs', 'It is still warm. Nobody was meant to come up here again, or to go down.'],
    memory: 'The stairs to the street are filled with concrete.',
    pays: { fragments: 15, pick: true },
  },
  {
    id: 'pumps', name: 'Pump room', at: [-46, 0],
    locks: [-5, 5].map((z) => [-49.78, 1.7, z, Math.PI / 2]),
    guards: [['agent', -44, -8], ['suppressor', -45, 6], ['agent', -43.5, 9], ['riot', -46, -3]],
    target: 'the door', starts: 'The door is going up', takes: 2.6,
    bar: solid(-50.6, 0, -PUMPS.half, -50, DOOR, PUMPS.half),
    lesson: ['Pipes no wider than an arm', 'But there is a plan on the wall: under the river, behind the flood gate, one tunnel comes up in the rail yard.'],
    memory: 'Nothing fits through the pipes in the pump room.',
    pays: { fragments: 25, heal: true },
  },
  {
    id: 'redline', name: 'Red line', at: [66, 18],
    locks: [15, 21].map((z) => [71.78, 1.7, z, -Math.PI / 2]),
    guards: [['marksman', 64, 14], ['agent', 60, 20.5], ['riot', 65, 18], ['agent', 57, 15], ['agent', 62, 17]],
    target: 'the signal box', starts: 'The signal is changing', takes: 6,
    lesson: ['The trains do not stop', 'The signal is green and the doors stay shut. Every driver has the same order, and your picture.'],
    memory: 'No red line train stops, whatever the signal says.',
    pays: { fragments: 40, pick: true },
  },
  {
    id: 'floodgate', name: 'Blue line', at: [-57, -18],
    locks: [-20.8, -15.2].map((z) => [GATE.x + 0.22, 1.7, z, Math.PI / 2]),
    guards: [['agent', -54, -14.5], ['riot', -55, -19], ['agent', -50, -21], ['agent', -46, -15], ['marksman', -34, -18]],
    target: 'the gate locks', starts: 'The flood gate is rising', takes: 14,
    bar: solid(GATE.x - 0.5, BED, -OUTER, GATE.x, TOP, -EDGE),
    lesson: ['The flood gate is open', 'There is air in the tunnel, and it smells of oil and rain.'],
    memory: 'The flood gate on the blue line opens, as long as nobody cuts the power.',
  },
];

/** Trains on the line that runs: quick, and by the clock. */
const RAILS: Rails = {
  top: BED + 0.2, west: play.minX, east: play.maxX, speed: 17,
  tracks: [{ way: 1, z: 26, first: 7, every: 26 }, { way: -1, z: 30, first: 18, every: 31 }],
};
const BOOTH = [-3.4, -1.6, 3.4, 1.6] as const;
/** Turnstiles on both sides of the hall: where a group of them begins, and how many. */
const TURNSTILES: [number, number][] = [[-14.5, 4], [-5.3, 4], [3.1, 4], [11, 3]];
const TURN = { z: 8.6, every: 1.05 };
/** A train that has not moved for a while. */
const PARKED = [14, 29];

function solids(): { boxes: BoxDef[]; blocks: [number, number, number, number][] } {
  const { floors, walls } = rooms.solids(play);
  const boxes = [...floors, ...walls.map(([a, b, c, d]) => solid(a, BED - 1, b, c, TOP, d))];
  for (const x of COLUMNS) for (const z of [23, 28, -23, -28]) if (z !== -28 || x > GATE.x) boxes.push(solid(x - 0.2, Math.abs(z) === 28 ? BED : 0, z - 0.2, x + 0.2, TOP, z + 0.2));
  // Above the doors, and beside the gate.
  boxes.push(solid(50, DOOR, -STAIRS.half, 50.5, TOP, STAIRS.half), solid(-50.5, DOOR, -PUMPS.half, -50, TOP, PUMPS.half));
  boxes.push(solid(BOOTH[0], 0, BOOTH[1], BOOTH[2], 2.9, BOOTH[3]));
  for (const side of [-1, 1]) for (const [x, n] of TURNSTILES) boxes.push(solid(x - 0.1, 0, side * TURN.z - 0.7, x + (n - 1) * TURN.every + 0.3, 1.05, side * TURN.z + 0.7));
  for (const x of PARKED) boxes.push(solid(x - 7.3, BED, -31.5, x + 7.3, BED + 3.7, -28.6));
  const run = STAIRS.x1 - STAIRS.x0;
  const [length, pitch, thick] = [Math.hypot(STAIRS.rise, run), Math.atan2(STAIRS.rise, run), 0.4];
  boxes.push({
    pos: [(STAIRS.x0 + STAIRS.x1) / 2 + (Math.sin(pitch) * thick) / 2, STAIRS.rise / 2 - (Math.cos(pitch) * thick) / 2, 0],
    size: [STAIRS.half * 2, thick, length], color: '', yaw: Math.PI / 2, pitch: -pitch,
  });
  boxes.push(solid(POURED, 0, -STAIRS.half, 64, TOP, STAIRS.half), solid(PUMPS.x0, 0, -PUMPS.half, PUMPS.x0 + 2.6, TOP, PUMPS.half));
  return { boxes, blocks: walls.map((w) => [...w] as [number, number, number, number]) };
}

/** Iron, tiles and lamps, and two lines of rails. */
function build(): Built {
  const s = new Shape();
  const r = new Shape();
  const glows: Glow[] = [];
  for (const side of [1, -1]) {
    const west = side > 0 ? -66 : -60;
    for (const x of COLUMNS) {
      if (x >= west) {
        // Riveted columns with a foot and a head.
        s.paint('#3d4f4b', 'iron').box([x - 0.16, 0, side * 23 - 0.16], [x + 0.16, TOP - 0.5, side * 23 + 0.16], 'yY').box([x - 0.26, 0, side * 23 - 0.26], [x + 0.26, 0.5, side * 23 + 0.26], 'y');
        s.box([x - 0.34, TOP - 0.9, side * 23 - 0.34], [x + 0.34, TOP - 0.5, side * 23 + 0.34], 'Y');
        s.paint('#35423f', 'iron').box([x - 0.16, BED, side * 28 - 0.16], [x + 0.16, TOP - 0.5, side * 28 + 0.16], 'yY');
      }
      const [a, b] = [side * INNER, side * OUTER].sort((p, q) => p - q);
      if (x >= west) r.paint('#2c3634', 'iron').box([x - 0.15, TOP - 0.5, a], [x + 0.15, TOP, b], 'YzZ');
    }
    // The edge of the platform, and a strip that one can feel through a shoe.
    const [from, to] = [side > 0 ? play.minX : GATE.x, play.maxX];
    r.paint('#b9b5a8', 'concrete').box([from, -0.18, side * EDGE - 0.08], [to, 0.012, side * EDGE + 0.08]);
    r.paint('#d2a325', 'roadpaint').box([from, 0, side * 23.62 - 0.14], [to, 0.014, side * 23.62 + 0.14], 'y');
    for (const z of [26, 30]) {
      const [p, q] = side > 0 ? [-FAR, FAR] : [-FAR, FAR];
      for (const dz of [-0.72, 0.72]) r.paint('#8d8f90', 'steel').box([p, BED + 0.1, side * z + dz - 0.035], [q, BED + 0.2, side * z + dz + 0.035], 'yxX');
      r.paint('#6b3226', 'iron').box([p, BED + 0.1, side * (z + 1.35) - 0.05], [q, BED + 0.27, side * (z + 1.35) + 0.05], 'yxX');
      r.paint('#3a2f26', 'wood');
      for (let x = -96; x <= 96; x += 0.9) r.box([x - 0.12, BED, side * z - 1.25], [x + 0.12, BED + 0.1, side * z + 1.25], 'y');
    }
    // A band of colour along the wall, for each line its own.
    r.paint(side > 0 ? '#a8281c' : '#1d5fa8', 'tile').box([side > 0 ? -72 : GATE.x, 2.2, side * OUTER - 0.03], [72, 2.55, side * OUTER + 0.03], side > 0 ? 'Z' : 'z');
  }

  for (const [x, y, z, strength, hue = 'cold'] of LAMPS) {
    const [color, lit] = { cold: ['#e4fff4', '#dffbf0'], warm: ['#ffdca8', '#ffd9a0'], red: ['#ff5a46', '#ff4a38'] }[hue];
    if (hue === 'red' || y < 4.8) {
      r.paint('#23282a', 'iron').block([x, y, z], [0.34, 0.26, 0.3]).paint(lit, 'glassware', 'lamp').block([x, y - 0.03, z], [0.26, 0.18, 0.36]);
    } else {
      r.paint('#31383a', 'iron').block([x, y + 0.13, z], [1.9, 0.1, 0.34]).block([x - 0.7, (y + TOP) / 2, z], [0.03, TOP - y, 0.03], 'yY').block([x + 0.7, (y + TOP) / 2, z], [0.03, TOP - y, 0.03], 'yY');
      r.paint(lit, 'glassware', 'lamp').block([x, y + 0.05, z], [1.8, 0.07, 0.2]);
    }
    if (Math.abs(x) < 76) glows.push({ at: [x, y, z], color, size: 1.6 + strength * 1.3, strength: 0.22 + strength * 0.16 });
  }

  // The booth, with somebody's coffee still on the counter.
  const [a, b, c, d] = BOOTH;
  s.paint('#54605d', 'paint').box([a, 0, b], [c, 1.05, d], 'yY').box([a - 0.15, 2.6, b - 0.15], [c + 0.15, 2.9, d + 0.15]);
  s.paint('#1a2224', 'carglass').box([a + 0.06, 1.05, b + 0.06], [c - 0.06, 2.6, d - 0.06], 'yY');
  for (const x of [a + 0.06, 0, c - 0.06]) for (const z of [b + 0.06, d - 0.06]) s.paint('#54605d', 'paint').block([x, 1.82, z], [0.12, 1.56, 0.14], 'yY');
  s.paint('#ffdca8', 'glassware', 'lamp').block([0, 2.57, 0], [5, 0.05, 0.3]);
  for (const side of [-1, 1]) {
    for (const [x, n] of TURNSTILES) {
      for (let i = 0; i < n; i++) {
        const at = x + i * TURN.every;
        s.paint('#aab0b2', 'paint').block([at, 0.52, side * TURN.z], [0.24, 1.04, 1.4], 'y').paint('#2b3032', 'iron').block([at, 1.05, side * TURN.z], [0.26, 0.05, 1.42], 'y');
        if (i + 1 < n) for (const t of [0, 2.1, 4.2]) s.paint('#c2c8cb', 'chrome').tube([at + 0.12, 0.84, side * TURN.z], [at + 0.68, 0.84 + Math.sin(t) * 0.34, side * TURN.z + Math.cos(t) * 0.34], 0.022, 0.022, 5);
      }
    }
  }
  // Benches against the walls, and machines that sell tickets.
  for (const side of [-1, 1]) {
    for (const x of [-34, -24, 26, 34, 58]) {
      s.paint('#6d5a3e', 'wood').block([x, 0.45, side * 12.45], [2.4, 0.07, 0.5]).block([x, 0.85, side * 12.14], [2.4, 0.35, 0.06]);
      for (const dx of [-1, 1]) s.paint('#2b3032', 'iron').block([x + dx, 0.22, side * 12.45], [0.07, 0.44, 0.44], 'yY');
    }
    for (const z of [-5, -3.6, 3.6, 5]) {
      s.paint('#a9afb2', 'paint').block([side * 15.7, 0.95, z], [0.56, 1.9, 1.1], 'y').paint('#9fe8ff', 'glassware', 'lamp').block([side * 15.41, 1.4, z], [0.03, 0.4, 0.56]);
      glows.push({ at: [side * 15.3, 1.4, z], color: '#8fdcff', size: 1.6, strength: 0.28, way: [-side, 0, 0] });
    }
  }
  const car = railcar();
  for (const x of PARKED) s.add(car, [x, BED + 0.2, -30], Math.PI / 2);

  // Steps up to where the concrete begins.
  const steps = 14;
  for (let i = 0; i < steps; i++) {
    const [x, y] = [STAIRS.x0 + (i * (STAIRS.x1 - STAIRS.x0)) / steps, ((i + 1) * STAIRS.rise) / steps];
    if (x > POURED) break;
    s.paint('#7d7a72', 'concrete').box([x, y - STAIRS.rise / steps, -STAIRS.half], [POURED, y, STAIRS.half], 'yXzZ').paint('#b88f2a', 'roadpaint').box([x - 0.01, y - 0.05, -STAIRS.half], [x + 0.06, y + 0.01, STAIRS.half], 'yXzZ');
  }
  const random = seeded(77);
  for (let i = 0; i < 6; i++) for (let k = 0; k < 8; k++) {
    const [y, z] = [i * 1.07, -4 + k];
    s.paint(['#9a978f', '#928f87', '#a19e95'][Math.floor(random() * 3)], 'concrete').box([POURED - 0.1 - random() * 0.5 - i * 0.09, y, z], [POURED + 0.5, y + 1.07, z + 1], 'X');
  }
  for (const [x, z, half] of [[50.2, 0, STAIRS.half], [-50.2, 0, PUMPS.half]]) s.paint('#4c5654', 'iron').box([x - 0.3, DOOR, z - half], [x + 0.3, DOOR + 0.5, z + half]);
  r.paint('#6c6f6c', 'concrete').box([50.05, DOOR + 0.5, -STAIRS.half], [50.4, TOP, STAIRS.half], 'y').box([-50.4, DOOR + 0.5, -PUMPS.half], [-50.05, TOP, PUMPS.half], 'y');

  // Pumps.
  for (const z of [-2, 0, 2]) {
    s.paint('#2f5f4e', 'paint').tube([-55.4, 0, z], [-55.4, 1.7, z], 0.72, 0.72, 14).tube([-55.4, 1.7, z], [-55.4, 2.1, z], 0.72, 0.36, 14);
    for (const dx of [0, 0.34, 0.68]) s.paint('#7e8b90', 'iron').tube([-56.3 + dx, 2, z + 0.5], [-56.3 + dx, TOP, z + 0.5], 0.09, 0.09, 8);
    s.paint('#b3201a', 'iron').tube([-54.66, 1.2, z], [-54.56, 1.2, z], 0.26, 0.26, 12);
  }
  // The frame that the gate runs in.
  s.paint('#3b4446', 'iron').box([GATE.x - 0.7, BED, -OUTER], [GATE.x + 0.12, TOP, -OUTER + 0.5], 'z').box([GATE.x - 0.7, BED, -EDGE - 0.5], [GATE.x + 0.12, TOP, -EDGE], 'y').box([GATE.x - 0.7, GATE.rise - 0.3, -OUTER], [GATE.x - 0.5, TOP, -EDGE]);
  for (let i = 0; i < 8; i++) s.paint(i % 2 ? '#d8a92a' : '#1a1a1a', 'paint').box([GATE.x + 0.1, BED + i * 0.75, -EDGE - 0.42], [GATE.x + 0.15, BED + (i + 1) * 0.75, -EDGE - 0.08], 'x').box([GATE.x + 0.1, BED + i * 0.75, -OUTER + 0.08], [GATE.x + 0.15, BED + (i + 1) * 0.75, -OUTER + 0.42], 'x');
  // The signal box, and what it is wired to.
  s.paint('#5a6468', 'paint').box([71.2, 0, 16.4], [71.98, 2.3, 19.6], 'yX').paint('#1a2224', 'carglass').box([71.16, 1.3, 16.7], [71.2, 2.05, 19.3], 'X');
  for (let i = 0; i < 8; i++) s.paint(i % 3 ? '#ffb545' : '#ff4436', 'glassware', 'lamp').block([71.15, 0.95, 16.9 + i * 0.32], [0.04, 0.08, 0.12]);
  for (const z of [24.5, 31.5]) s.paint('#1c1f20', 'iron').block([70.5, 2.2, z], [0.4, 1.3, 0.4]);
  return { ground: rooms.draw(LAMPS, 0.34, { tile: '#d8dbd2', bare: '#99988f', ceiling: '#77776f' }).build(), solid: s, rest: r, glows };
}

function grille(): Shape {
  const s = new Shape();
  s.paint('#3a4143', 'iron');
  for (let z = -3.9; z <= 3.91; z += 0.26) s.block([50.6, DOOR / 2, z], [0.05, DOOR, 0.05], 'yY');
  for (const y of [0.1, 1.1, 2.2, 3.2]) s.block([50.6, y, 0], [0.09, 0.1, 8]);
  return s;
}

function door(): Shape {
  const s = new Shape();
  for (let i = 0; i < 12; i++) s.paint(i % 2 ? '#56635f' : '#4b5754', 'steel').box([-50.5, i * (DOOR / 12), -PUMPS.half], [-50.42, (i + 1) * (DOOR / 12), PUMPS.half], 'x');
  return s;
}

function gate(): Shape {
  const s = new Shape();
  const [a, b] = [-OUTER + 0.4, -EDGE - 0.4];
  s.paint('#59666a', 'iron').box([GATE.x - 0.42, BED, a], [GATE.x - 0.12, TOP - 0.1, b]);
  for (let y = BED + 0.5; y < TOP; y += 1.15) s.paint('#465256', 'iron').box([GATE.x - 0.12, y, a], [GATE.x + 0.06, y + 0.2, b], 'x');
  for (let z = a + 1.2; z < b; z += 1.6) s.box([GATE.x - 0.12, BED, z - 0.09], [GATE.x, TOP - 0.1, z + 0.09], 'x');
  return s.paint('#d8a92a', 'paint').box([GATE.x - 0.45, BED, a], [GATE.x + 0.08, BED + 0.28, b]);
}

const LETTERING: Lettering[] = [
  { text: 'EXIT TO STREET', ink: '#ffffff', ground: '#1f2325' },
  { text: 'PUMPS  KEEP OUT', ink: '#1a1a1a', ground: '#ffc531' },
  { text: 'RED LINE', ink: '#ffffff', ground: '#a8281c' },
  { text: 'BLUE LINE  CLOSED', ink: '#ffffff', ground: '#1d5fa8' },
  { text: 'FLOOD GATE  STAND CLEAR', ink: '#b3201a', ground: '#e8ebee' },
  { text: 'CANAL AND NINTH', ink: '#ffffff', ground: '#23302d' },
];
const hung = (text: number, x: number, y: number, z: number, width: number): Board[] => [{ text, at: [x - 0.05, y, z], right: [0, -1], width }, { text, at: [x + 0.05, y, z], right: [0, 1], width }];
const BOARDS: Board[] = [
  { text: 0, at: [49.88, DOOR + 0.25, 0], right: [0, -1], width: 4.6 },
  { text: 1, at: [-49.88, DOOR + 0.25, 0], right: [0, 1], width: 4.2 },
  { text: 4, at: [GATE.x + 0.06, 3.5, -18], right: [0, 1], width: 5.4 },
  ...[-52, -20, 20, 50].flatMap((x) => hung(2, x, 3.9, 18, 3.6)),
  ...[-20, 20, 54].flatMap((x) => hung(3, x, 3.9, -18, 4.6)),
  ...[-36, 0, 36].map((x): Board => ({ text: 5, at: [x, 3.1, OUTER - 0.05], right: [1, 0], width: 5.4 })),
  ...[-30, 2, 40].map((x): Board => ({ text: 5, at: [x, 3.1, -OUTER + 0.05], right: [-1, 0], width: 5.4 })),
  { text: 2, at: [0, 4, 11.9], right: [1, 0], width: 4 },
  { text: 3, at: [0, 4, -11.9], right: [-1, 0], width: 4.8 },
];

/** Under the streets: one line that runs, one that does not, and three passages from one to the other. */
export const UNDERGROUND: Place = {
  id: 'underground',
  name: 'The underground',
  intro: 'A station that no map shows any more. There are four ways out.',
  find: 'Find a way out of the station',
  between: 'the platforms',
  ways: UNDERGROUND_WAYS,
  away: {
    by: 'foot', from: [-71.8, -3, -OUTER], to: [GATE.x - 1.5, 5, -EDGE], mark: [GATE.x - 3, 0.8, -28],
    go: 'Go through the flood gate', sealed: 'The power is off',
  },
  alarm: { text: 'The alarm is out. It cuts the power down here for a minute.', seconds: 60 },
  active: [2, 7],
  mix: { agent: 6, riot: 2, drone: 1, suppressor: 1 },
  stock: ['drum', 'bin', 'chest', 'newsbox'],
  boss: 'controller',
  ending: [
    'Behind the gate the tunnel drops under the river. The water comes up to your knees.',
    'You count your steps, and lose count. Somewhere above you a ship goes by.',
    'Then there is gravel under your shoes, and rain, and rows and rows of freight wagons.',
  ],
  next: 'railyard',
  map: { rails: [[play.minX, 26, play.maxX, 26], [play.minX, 30, play.maxX, 30], [play.minX, -28, play.maxX, -28]] },
  fittings: {
    still: () => new Shape().paint('#3b4446', 'iron').box([GATE.x - 0.02, 2.95, -20.9], [GATE.x + 0.02, 4.05, -15.1], 'x'),
    moving: [
      { name: 'grille', way: 'stairs', at: [0, 0, 0], shape: grille, move: (mesh, s) => (mesh.position.y = s * (DOOR - 0.15)) },
      {
        name: 'door', way: 'pumps', at: [0, 0, 0], shape: door,
        move(mesh, s) {
          mesh.scaling.y = 1 - 0.95 * s;
          mesh.position.y = DOOR * 0.95 * s;
        },
      },
      // Slowly, and with a jolt now and then.
      { name: 'flood-gate', way: 'floodgate', at: [0, 0, 0], shape: gate, move: (mesh, s) => (mesh.position.y = (GATE.rise * (s * 9 + Math.sin(s * 9 * Math.PI * 2) * 0.12)) / 9) },
    ],
    fields: [[play.minX + 0.6, EDGE, play.minX + 0.6, OUTER], [play.maxX - 0.6, EDGE, play.maxX - 0.6, OUTER], [play.maxX - 0.6, -OUTER, play.maxX - 0.6, -EDGE]],
    high: TOP,
    boards: BOARDS,
    lettering: LETTERING,
    shine(out, started, time) {
      const green = started('redline');
      for (const z of [24.5, 31.5]) out.push({ at: [70.2, green ? 1.9 : 2.5, z], color: green ? '#2dffb0' : '#ff3b2a', size: 2.6, strength: 1 });
      const moving = started('floodgate');
      for (const z of [-OUTER + 0.5, -EDGE - 0.3]) out.push({ at: [GATE.x + 0.4, 4.6, z], color: moving ? '#ffb545' : '#ff3b2a', size: moving ? 5 : 3, strength: moving ? (time % 0.8 < 0.4 ? 1 : 0.15) : 0.5 });
    },
  },
};

/** What lies about and can be thrown. */
function litter(): LevelDef['props'] {
  const random = seeded(1943);
  const out: LevelDef['props'] = [];
  const put = (x: number, z: number, y = 0) => {
    const roll = random();
    const type = roll < 0.24 ? 'bin' : roll < 0.48 ? 'newsbox' : roll < 0.72 ? 'drum' : roll < 0.92 ? 'chest' : 'gas';
    out.push({ type, pos: [x, y + 0.02, z], yaw: random() * 6 });
    if (type === 'chest' && random() < 0.5) out.push({ type, pos: [x, y + 0.84, z], yaw: random() * 0.4 });
  };
  for (const side of [-1, 1]) {
    for (let x = side > 0 ? -66 : -52; x < 69; x += 4.5 + random() * 3.5) {
      const z = random() < 0.6 ? 13.4 + random() * 0.8 : 21.2 + random() * 0.6;
      // Nothing in front of a passage.
      if (z < 16 && [[-51, -41], [-17, 17], [41, 51]].some(([a, b]) => x > a && x < b)) continue;
      put(x, side * z);
    }
  }
  for (const [x, z] of [[-48.8, -9], [-43, 3], [-43.2, -6.5], [-48.6, 8.5], [43.2, -3], [48.6, -8.5], [43.2, 9.5], [48.8, 9.5], [-12, 3], [-9, -4], [12, 4.6], [8, -5.4], [6, 4], [-6, 5.5], [-13, -6], [60, 13.6], [63, 21.4], [67.5, 21.6], [54, 21.3], [59, 16.5], [-59.5, -13.3], [-53, -21.5], [-51, -13.2], [-48, -19.5], [-57, -22.2], [-44, -21.7], [-41, -13.3]]) put(x, z);
  for (const [x, z] of [[-52, -26], [-34, -30], [-20, -25.5], [34, -25.6], [58, -30]]) put(x, z, BED);
  return out;
}

export const layOutUnderground = (): LevelDef & { city: CityPlan } => {
  const { boxes, blocks } = solids();
  const drops: [number, number][] = [];
  for (let x = -54; x <= 66; x += 10) drops.push([x, 17.5], [x + 3, -17.5]);
  for (const x of [-10, 10]) for (const z of [-5, 5]) drops.push([x, z]);
  return {
    theme: 'underground',
    tier: 4,
    bounds: play,
    bare: true,
    wallHeight: TOP,
    showWalls: false,
    ceiling: TOP,
    playerStart: [0, 0.95, -9.9],
    boxes,
    ramps: SLOPES.map((x) => ({ x, width: 5, fromZ: -28.6, toZ: -EDGE, height: -BED, base: BED })),
    props: litter(),
    decor: [],
    posts: COLUMNS.flatMap((x) => [23, -23].filter((z) => z > 0 || x > GATE.x).map((z) => ({ x, z, bottom: 0, top: TOP - 0.5 }))),
    paint: [],
    city: { grid: nowhere(play), towers: [], blocks, place: UNDERGROUND, rails: RAILS, guards: [['agent', -4, 16], ['agent', 6, 18], ['riot', 0, 20], ['agent', 10, 15]], drops, parked: [], built: build },
  };
};

import type { BoxDef } from '../world/LevelDef';
import { Shape } from './Shape';
import { STREETS } from './streets';

/** The elevated railway over the side street: two tracks on steel legs. */
export const RAIL = {
  /** Top of the rails, where wheels run. */
  top: 6.95,
  /** Lowest edge of the steel over the road. */
  under: 5.35,
  /** Middle of each track; trains keep right. */
  tracks: [-2.05, 2.05],
  half: 4.25,
  /** Legs stand here on either side, clear of the lanes. */
  legs: 5.3,
  /** No legs on the avenue: the first pair stands this far out, the next ones each so much farther. */
  first: 15,
  every: 12.5,
} as const;

const PAINT = '#4a5350';
const DARK = '#333a39';
const RUST = '#5b463b';

const legsAt = (reach: number): number[] => {
  const out: number[] = [];
  for (let x: number = RAIL.first; x < reach; x += RAIL.every) out.push(x, -x);
  return out;
};

/** What of it can be stood on or run into. */
export function railSolids(half: number): BoxDef[] {
  const deck = (RAIL.under + 0.75 + RAIL.top) / 2;
  const boxes: BoxDef[] = [{ pos: [0, deck, 0], size: [half * 2, RAIL.top - RAIL.under - 0.75, RAIL.half * 2], color: '' }];
  for (const x of legsAt(half)) {
    for (const s of [-1, 1]) boxes.push({ pos: [x, RAIL.under / 2, s * RAIL.legs], size: [0.44, RAIL.under, 0.44], color: '' });
    boxes.push({ pos: [x, RAIL.under + 0.37, 0], size: [0.5, 0.74, RAIL.legs * 2 + 0.5], color: '' });
  }
  return boxes;
}

export function buildRail(): Shape {
  const s = new Shape();
  const { top, under, tracks, half, legs, first } = RAIL;
  const reach = STREETS.reach;
  const near = 62;
  const steel = (hex = PAINT) => s.paint(hex, 'iron');

  for (const x of legsAt(reach)) {
    for (const side of [-1, 1]) {
      const z = side * legs;
      // An H of plates, on a foot, with a bracket at the top.
      steel().block([x - 0.17, under / 2, z], [0.05, under, 0.42], 'yY').block([x + 0.17, under / 2, z], [0.05, under, 0.42], 'yY').block([x, under / 2, z], [0.3, under, 0.05], 'yYxX');
      steel(DARK).block([x, 0.2, z], [0.7, 0.4, 0.7], 'y');
      if (Math.abs(x) > near) continue;
      for (let y = 0.9; y < under; y += 0.85) for (const dx of [-0.2, 0.2]) steel(RUST).block([x + dx, y, z], [0.02, 0.07, 0.3], dx > 0 ? 'x' : 'X');
      const inner = side * (legs - 1.15);
      for (const dx of [-0.12, 0.12]) {
        const [a, b, c] = [[x + dx, under, z], [x + dx, under - 1.15, z], [x + dx, under, inner]] as [[number, number, number], [number, number, number], [number, number, number]];
        steel().face(a, b, c).face(a, c, b);
      }
    }
    steel().block([x, under + 0.37, 0], [0.34, 0.74, legs * 2 + 0.42]);
    steel(DARK).block([x, under + 0.03, 0], [0.5, 0.06, legs * 2 + 0.44]).block([x, under + 0.72, 0], [0.5, 0.06, legs * 2 + 0.44]);
  }

  // Girders along the track, two under each.
  for (const track of tracks) {
    for (const dz of [-0.75, 0.75]) {
      steel().box([-reach, under + 0.74, track + dz - 0.03], [reach, top - 0.36, track + dz + 0.03], 'xX');
      steel(DARK).box([-reach, under + 0.72, track + dz - 0.16], [reach, under + 0.77, track + dz + 0.16], 'xX');
    }
    // Sleepers with gaps that light falls through, and rails on them.
    s.paint('#4b4038', 'wood');
    for (let x = -near; x < near; x += 0.62) s.block([x, top - 0.27, track], [0.24, 0.18, 2.7], '');
    for (const sx of [-1, 1]) s.box([Math.min(sx * near, sx * reach), top - 0.36, track - 1.35], [Math.max(sx * near, sx * reach), top - 0.18, track + 1.35], 'xX');
    for (const dz of [-0.72, 0.72]) s.paint('#7b6a5e', 'steel').box([-reach, top - 0.18, track + dz - 0.035], [reach, top, track + dz + 0.035], 'xXy');
  }
  // A planked walk and a railing along each side.
  for (const side of [-1, 1]) {
    const z = side * (half - 0.35);
    s.paint('#57493f', 'wood').box([-reach, top - 0.3, z - 0.34], [reach, top - 0.22, z + 0.34], 'xX');
    const edge = side * half;
    for (const y of [0.45, 0.95]) steel().box([-reach, top - 0.22 + y, edge - 0.025], [reach, top - 0.17 + y, edge + 0.025], 'xX');
    for (let x = -near; x <= near; x += 2.5) steel().block([x, top + 0.24, edge], [0.05, 0.98, 0.05], 'yY');
    // Over the avenue, where nothing holds it up from below, the edge is one deep riveted plate.
    steel().box([-first, under - 0.05, edge - 0.03], [first, top - 0.05, edge + 0.03]);
    steel(DARK).box([-first, under - 0.08, edge - 0.2], [first, under, edge + 0.2]).box([-first, top - 0.08, edge - 0.2], [first, top - 0.01, edge + 0.2]);
    for (let x = -first; x <= first; x += 1.5) steel().block([x, (under + top) / 2, edge], [0.07, top - under - 0.1, 0.24], 'yY');
    steel().box([-reach, under + 0.9, edge - 0.03], [-first, top - 0.2, edge + 0.03]).box([first, under + 0.9, edge - 0.03], [reach, top - 0.2, edge + 0.03]);
  }
  return s;
}

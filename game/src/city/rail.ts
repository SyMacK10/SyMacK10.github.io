import type { BoxDef } from '../world/LevelDef';
import { Shape } from './Shape';
import { ends, type Grid } from './streets';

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

/** Where pairs of legs stand between two places: every so often from each avenue on, and none on one. */
export function legsAt({ avenues }: Grid, west: number, east: number): number[] {
  const out: number[] = [];
  const last = avenues[avenues.length - 1];
  for (let d: number = RAIL.first; d < Math.max(east - last, avenues[0] - west); d += RAIL.every) {
    if (last + d < east) out.push(last + d);
    if (avenues[0] - d > west) out.push(avenues[0] - d);
  }
  avenues.slice(1).forEach((ax, i) => {
    for (let x = avenues[i] + RAIL.first; x <= ax - RAIL.first; x += RAIL.every) out.push(x);
  });
  return out;
}

/** What of it can be stood on or run into. */
export function railSolids(grid: Grid): BoxDef[] {
  const { minX, maxX } = grid.play;
  const deck = (RAIL.under + 0.75 + RAIL.top) / 2;
  const boxes: BoxDef[] = [{ pos: [(minX + maxX) / 2, deck, 0], size: [maxX - minX, RAIL.top - RAIL.under - 0.75, RAIL.half * 2], color: '' }];
  for (const x of legsAt(grid, minX, maxX)) {
    for (const s of [-1, 1]) boxes.push({ pos: [x, RAIL.under / 2, s * RAIL.legs], size: [0.44, RAIL.under, 0.44], color: '' });
    boxes.push({ pos: [x, RAIL.under + 0.37, 0], size: [0.5, 0.74, RAIL.legs * 2 + 0.5], color: '' });
  }
  return boxes;
}

export function buildRail(grid: Grid): Shape {
  const s = new Shape();
  const { top, under, tracks, half, legs, first } = RAIL;
  const { avenues } = grid;
  const { west, east } = ends(grid);
  // Close to where anyone walks there is more to see.
  const [nearWest, nearEast] = [avenues[0] - 62, avenues[avenues.length - 1] + 62];
  const steel = (hex = PAINT) => s.paint(hex, 'iron');

  for (const x of legsAt(grid, west, east)) {
    for (const side of [-1, 1]) {
      const z = side * legs;
      // An H of plates, on a foot, with a bracket at the top.
      steel().block([x - 0.17, under / 2, z], [0.05, under, 0.42], 'yY').block([x + 0.17, under / 2, z], [0.05, under, 0.42], 'yY').block([x, under / 2, z], [0.3, under, 0.05], 'yYxX');
      steel(DARK).block([x, 0.2, z], [0.7, 0.4, 0.7], 'y');
      if (x < nearWest || x > nearEast) continue;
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
      steel().box([west, under + 0.74, track + dz - 0.03], [east, top - 0.36, track + dz + 0.03], 'xX');
      steel(DARK).box([west, under + 0.72, track + dz - 0.16], [east, under + 0.77, track + dz + 0.16], 'xX');
    }
    // Sleepers with gaps that light falls through, and rails on them.
    s.paint('#4b4038', 'wood');
    for (let x = nearWest; x < nearEast; x += 0.62) s.block([x, top - 0.27, track], [0.24, 0.18, 2.7], '');
    s.box([west, top - 0.36, track - 1.35], [nearWest, top - 0.18, track + 1.35], 'xX').box([nearEast, top - 0.36, track - 1.35], [east, top - 0.18, track + 1.35], 'xX');
    for (const dz of [-0.72, 0.72]) s.paint('#7b6a5e', 'steel').box([west, top - 0.18, track + dz - 0.035], [east, top, track + dz + 0.035], 'xXy');
  }
  // A planked walk and a railing along each side.
  for (const side of [-1, 1]) {
    const z = side * (half - 0.35);
    s.paint('#57493f', 'wood').box([west, top - 0.3, z - 0.34], [east, top - 0.22, z + 0.34], 'xX');
    const edge = side * half;
    for (const y of [0.45, 0.95]) steel().box([west, top - 0.22 + y, edge - 0.025], [east, top - 0.17 + y, edge + 0.025], 'xX');
    for (let x = nearWest; x <= nearEast; x += 2.5) steel().block([x, top + 0.24, edge], [0.05, 0.98, 0.05], 'yY');
    // Over an avenue, where nothing holds it up from below, the edge is one deep riveted plate.
    for (const ax of avenues) {
      steel().box([ax - first, under - 0.05, edge - 0.03], [ax + first, top - 0.05, edge + 0.03]);
      steel(DARK).box([ax - first, under - 0.08, edge - 0.2], [ax + first, under, edge + 0.2]).box([ax - first, top - 0.08, edge - 0.2], [ax + first, top - 0.01, edge + 0.2]);
      for (let x = -first; x <= first; x += 1.5) steel().block([ax + x, (under + top) / 2, edge], [0.07, top - under - 0.1, 0.24], 'yY');
    }
    const beside = [west, ...avenues.flatMap((ax) => [ax - first, ax + first]), east];
    for (let i = 0; i < beside.length; i += 2) steel().box([beside[i], under + 0.9, edge - 0.03], [beside[i + 1], top - 0.2, edge + 0.03]);
  }
  return s;
}

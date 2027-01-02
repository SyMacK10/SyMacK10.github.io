import { HEAD, SIGNALS } from './models';
import { crossings, ends, isBarred, offLine, STREETS, type Grid } from './streets';

/** One of the four posts with signals: where it stands and which traffic it is for. */
export interface SignalPost {
  pos: [number, number, number];
  yaw: number;
  /** Which way traffic runs that looks at it. */
  axis: 'x' | 'z';
}

const { avenue: A, street: S, curbX, curbZ, curb } = STREETS;

/** Where people wait for the bus: x and z. On the first avenue only. */
export const SHELTERS: [number, number][] = [[-curbX - 1.5, 27], [curbX + 1.5, -24]];
export const sheltersIn = (grid: Grid): [number, number][] => (grid.elevated ? SHELTERS : []);

/** Beyond the crossing, as seen by who waits in front of it. */
const AT_CROSSING: SignalPost[] = [
  { pos: [curbX + 0.7, curb, S - 0.4], yaw: 0, axis: 'z' },
  { pos: [-curbX - 0.7, curb, -S + 0.4], yaw: Math.PI, axis: 'z' },
  { pos: [A - 0.6, curb, -curbZ - 0.7], yaw: Math.PI / 2, axis: 'x' },
  { pos: [-A + 0.6, curb, curbZ + 0.7], yaw: -Math.PI / 2, axis: 'x' },
];
export const signalPosts = (grid: Grid): SignalPost[] =>
  crossings(grid).flatMap(([cx, cz]) => AT_CROSSING.map(({ pos: [x, y, z], ...rest }): SignalPost => ({ ...rest, pos: [cx + x, y, cz + z] })));
export const kind = (axis: SignalPost['axis']) => (axis === 'z' ? 'signal' : 'signal_low');

export interface Lamp {
  x: number;
  z: number;
  yaw: number;
}

/** Lamps along the avenues, and along side streets without the railway, which has smaller ones of its own. `walked`: only where anyone can walk. */
export function lampPosts(grid: Grid, walked = false): Lamp[] {
  const out: Lamp[] = [];
  const { streets, avenues, play, elevated } = grid;
  const end = ends(grid);
  const last = streets[streets.length - 1];
  for (const ax of avenues) {
    for (const side of [-1, 1]) {
      for (let z = S + 7; z < STREETS.reach; z += 24) {
        for (const along of [-1, 1]) {
          const at = (along > 0 ? last : 0) + along * (z + (side > 0 ? 0 : 9));
          out.push({ x: ax + side * (curbX + 0.55), z: at, yaw: side > 0 ? Math.PI : 0 });
        }
      }
      streets.slice(1).forEach((sz, i) => {
        for (let z = streets[i] + S + 7 + (side > 0 ? 0 : 9); z < sz - S - 3; z += 24) out.push({ x: ax + side * (curbX + 0.55), z, yaw: side > 0 ? Math.PI : 0 });
      });
    }
  }
  for (const sz of elevated ? streets.slice(1) : streets) {
    for (const side of [-1, 1]) {
      for (let x = end.west + (side > 0 ? 4 : 16); x < end.east; x += 24) if (offLine(avenues, x) > A + 2 && !isBarred(grid, 'x', sz, side, x)) out.push({ x, z: sz + side * (curbZ + 0.55), yaw: side * (Math.PI / 2) });
    }
  }
  const spare = 5;
  return walked ? out.filter(({ x, z }) => x > play.minX - spare && x < play.maxX + spare && z > play.minZ - spare && z < play.maxZ + spare) : out;
}

/** Where each lamp of a signal hangs in the world: both its heads, for red, amber and green. */
export function signalLamps({ pos: [x, y, z], yaw, axis }: SignalPost): [number, number, number][][] {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const place = (px: number, py: number, pz: number): [number, number, number] => [x + px * c + pz * s, y + py, z - px * s + pz * c];
  const { arm, height } = SIGNALS[kind(axis)];
  return [1, 0, -1].map((i) => [place(arm, height + i * HEAD.step, -0.13), place(HEAD.x, HEAD.y + i * HEAD.step, -0.13)]);
}

import { HEAD, SIGNALS } from './models';
import { STREETS } from './streets';

/** One of the four posts with signals: where it stands and which traffic it is for. */
export interface SignalPost {
  pos: [number, number, number];
  yaw: number;
  /** Which way traffic runs that looks at it. */
  axis: 'x' | 'z';
}

const { avenue: A, street: S, curbX, curbZ, curb } = STREETS;

/** Where people wait for the bus: x and z. */
export const SHELTERS: [number, number][] = [[-curbX - 1.5, 27], [curbX + 1.5, -24]];

/** Beyond the crossing, as seen by who waits in front of it. */
export const SIGNAL_POSTS: SignalPost[] = [
  { pos: [curbX + 0.7, curb, S - 0.4], yaw: 0, axis: 'z' },
  { pos: [-curbX - 0.7, curb, -S + 0.4], yaw: Math.PI, axis: 'z' },
  { pos: [A - 0.6, curb, -curbZ - 0.7], yaw: Math.PI / 2, axis: 'x' },
  { pos: [-A + 0.6, curb, curbZ + 0.7], yaw: -Math.PI / 2, axis: 'x' },
];
export const kind = (axis: SignalPost['axis']) => (axis === 'z' ? 'signal' : 'signal_low');

/** Lamps along the avenue; the side street has the railway overhead and smaller ones on its legs. */
export function lampPosts(reach: number): { x: number; z: number; yaw: number }[] {
  const out: { x: number; z: number; yaw: number }[] = [];
  for (const side of [-1, 1]) {
    for (let z = S + 7; z < reach; z += 24) for (const along of [-1, 1]) out.push({ x: side * (curbX + 0.55), z: along * (z + (side > 0 ? 0 : 9)), yaw: side > 0 ? Math.PI : 0 });
  }
  return out;
}

/** Where each lamp of a signal hangs in the world: both its heads, for red, amber and green. */
export function signalLamps({ pos: [x, y, z], yaw, axis }: SignalPost): [number, number, number][][] {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const place = (px: number, py: number, pz: number): [number, number, number] => [x + px * c + pz * s, y + py, z - px * s + pz * c];
  const { arm, height } = SIGNALS[kind(axis)];
  return [1, 0, -1].map((i) => [place(arm, height + i * HEAD.step, -0.13), place(HEAD.x, HEAD.y + i * HEAD.step, -0.13)]);
}

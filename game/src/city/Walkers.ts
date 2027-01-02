import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Random } from '../core/random';
import { isBarred, offLine, STREETS, type Grid } from './streets';
import type { Axis, Signals } from './Signals';
import type { Obstacle } from './Traffic';

export type Gait = 'walk' | 'run' | 'idle';

export interface Walker {
  /** Who they look like, as a number to be taken modulo the looks there are. */
  look: number;
  size: number;
  /** They go back and forth along one pavement. */
  axis: Axis;
  way: 1 | -1;
  /** Middle of the street they walk along. */
  street: number;
  /** Where on the pavement, seen from there, and how far they have stepped aside from there. */
  lane: number;
  aside: number;
  s: number;
  pace: number;
  gait: Gait;
  /** Metres walked in this gait, or seconds stood still. */
  phase: number;
  yaw: number;
  x: number;
  y: number;
  z: number;
  /** Seconds left of running for their life. */
  fear: number;
}

export const COUNT = 84;
const REACH = 120;
const { curbX, curbZ, curb } = STREETS;
/** Across the pavement, from the curb's side to the wall's. */
const BAND: Record<Axis, [number, number]> = { z: [11.5, 13.3], x: [7.0, 9.5] };
/** Where the road begins that each has to cross. */
const ROAD: Record<Axis, number> = { z: curbZ, x: curbX };
const RUN = 4.7;
/** Where there is more city than people, they are kept within this distance of the player, and come back no nearer than that. */
const KEPT = 118;
const BACK = 84;
/** Trouble this near sends them running. */
const EARSHOT = 24;

/** People on the pavement. They cannot be lifted, and want nothing to do with any of this. */
export class Walkers {
  readonly all: Walker[] = [];
  /** Everyone is somewhere near the player. */
  private gathered = false;

  constructor(
    private readonly signals: Signals,
    private readonly random: Random,
    private readonly grid: Grid,
  ) {
    const streets = grid.avenues.length + grid.streets.length > 0;
    for (let i = 0; i < (streets ? COUNT : 0); i++) {
      const axis: Axis = i % 5 < 3 ? 'z' : 'x';
      const [near, far] = BAND[axis];
      const side = random() < 0.5 ? -1 : 1;
      const way = random() < 0.5 ? -1 : 1;
      let s = 0;
      // More of them near the crossing, none in the road.
      do s = (random() - 0.5) * 2 * REACH * (random() < 0.6 ? 0.42 : 1);
      while (Math.abs(s) < ROAD[axis] + 1);
      const pace = 1.2 + random() * 0.5;
      // Keep right, like the cars.
      const inner = (axis === 'z' ? way * side : -way * side) > 0;
      const lane = side * (near + (far - near) * (inner ? 0.5 + random() * 0.5 : random() * 0.5));
      this.all.push({
        look: i, size: 0.94 + random() * 0.1, axis, way, street: 0, lane, aside: 0, s, pace, gait: 'walk', phase: random() * 5,
        yaw: this.facing(axis, way), x: 0, y: curb, z: 0, fear: 0,
      });
    }
    for (const w of this.all) this.place(w);
  }

  /** Something happened here. Everybody close runs the other way. */
  scare(point: Vector3, reach = EARSHOT): void {
    for (const w of this.all) {
      if (Math.hypot(w.x - point.x, w.z - point.z) > reach) continue;
      w.fear = Math.max(w.fear, 4 + this.random() * 4);
      const from = w.axis === 'z' ? point.z : point.x;
      w.way = w.s >= from ? 1 : -1;
    }
  }

  update(dt: number, player: Vector3): void {
    for (const w of this.all) {
      w.fear = Math.max(0, w.fear - dt);
      const scared = w.fear > 0;
      const road = ROAD[w.axis];
      // At the curb, about to step into the road.
      const at = this.ahead(w);
      const before = at * w.way - road - 0.5 - w.s * w.way;
      const waits = !scared && before >= 0 && before < 0.35 && !this.signals.walk(w.axis, (road * 2) / w.pace);
      const gait: Gait = scared ? 'run' : waits ? 'idle' : 'walk';
      if (gait !== w.gait) {
        w.gait = gait;
        w.phase = gait === 'idle' ? w.look * 1.7 : 0;
      }
      // Late on the road they hurry.
      const late = Math.abs(w.s - at) < road && this.signals.state(w.axis).light !== 'green';
      const speed = scared ? RUN : waits ? 0 : w.pace * (late ? 1.5 : 1);
      w.phase += waits ? dt : speed * dt;
      w.s += w.way * speed * dt;
      if (this.large) this.keep(w, player);
      else if (Math.abs(w.s) > REACH) w.s = -w.way * REACH;
      this.stepAside(w, dt, player);
      this.place(w);
      const turn = this.facing(w.axis, w.way) - w.yaw;
      w.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 9);
    }
    this.gathered = true;
  }

  /** Those in the road, for the drivers. */
  onRoad(out: Obstacle[]): void {
    for (const w of this.all) if (offLine(this.across(w.axis), w.s) < ROAD[w.axis] + 0.2) out.push({ x: w.x, z: w.z, w: 0.35, d: 0.35 });
  }

  private stepAside(w: Walker, dt: number, player: Vector3): void {
    const [along, across] = w.axis === 'z' ? [player.z, player.x] : [player.x, player.z];
    const ahead = (along - w.s) * w.way;
    const gap = w.street + w.lane + w.aside - across;
    const close = Math.abs(player.y - 1) < 1.6 && ahead > -0.6 && ahead < 2.6 && Math.abs(gap) < 0.95;
    const wish = close ? w.aside + (gap >= 0 ? 1 : -1) * (0.95 - Math.abs(gap)) : 0;
    w.aside += (Math.max(-1.6, Math.min(1.6, wish)) - w.aside) * Math.min(1, dt * (close ? 6 : 1.5));
  }

  private get large(): boolean {
    return this.grid.avenues.length + this.grid.streets.length > 2;
  }

  /** The roads that cross the one they walk along. */
  private across(axis: Axis): readonly number[] {
    return axis === 'z' ? this.grid.streets : this.grid.avenues;
  }

  /** Middle of the road they come to next, or are on. */
  private ahead({ axis, way, s }: Walker): number {
    const lines = this.across(axis);
    const coming = lines.filter((l) => (l - s) * way > -ROAD[axis]);
    if (coming.length === 0) return lines[way > 0 ? lines.length - 1 : 0];
    return way > 0 ? coming[0] : coming[coming.length - 1];
  }

  /** Nobody walks where something is built on the pavement. */
  private barred(axis: Axis, street: number, lane: number, s: number): boolean {
    return isBarred(this.grid, axis, street, lane, s);
  }

  /** Turns back where the way is barred. Whoever is left behind goes to walk another street. */
  private keep(w: Walker, player: Vector3): void {
    if (this.barred(w.axis, w.street, w.lane, w.s + w.way)) w.way = w.way > 0 ? -1 : 1;
    const far = Math.hypot(w.x - player.x, w.z - player.z);
    if (this.gathered && far < KEPT) return;
    const { random } = this;
    const nearest = this.gathered ? BACK : 0;
    for (let i = 0; i < 12; i++) {
      const axis: Axis = random() < 0.6 ? 'z' : 'x';
      const lines = axis === 'z' ? this.grid.avenues : this.grid.streets;
      const street = lines[Math.floor(random() * lines.length)];
      const [along, off] = axis === 'z' ? [player.z, player.x] : [player.x, player.z];
      const s = along + (random() < 0.5 ? -1 : 1) * (nearest + random() * (KEPT - 4 - nearest));
      const [near, wide] = BAND[axis];
      const lane = (random() < 0.5 ? -1 : 1) * (near + random() * (wide - near));
      const d = Math.hypot(s - along, street - off);
      if (d > KEPT - 2 || d < nearest || offLine(this.across(axis), s) < ROAD[axis] + 1 || this.barred(axis, street, lane, s)) continue;
      Object.assign(w, { axis, street, lane, s, aside: 0, fear: 0, way: random() < 0.5 ? -1 : 1 });
      w.yaw = this.facing(axis, w.way);
      return;
    }
  }

  private facing(axis: Axis, way: number): number {
    return (axis === 'x' ? Math.PI / 2 : 0) + (way < 0 ? Math.PI : 0);
  }

  private place(w: Walker): void {
    const across = w.street + w.lane + w.aside;
    [w.x, w.z] = w.axis === 'z' ? [across, w.s] : [w.s, across];
    // Down from the curb and up again.
    const out = offLine(this.across(w.axis), w.s) - ROAD[w.axis];
    w.y = curb * Math.max(0, Math.min(1, out / 0.3 + 0.5));
  }
}

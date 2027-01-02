import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { pickWeighted, type Random } from '../core/random';
import { Enemy } from '../entities/Enemy';
import type { Game } from '../Game';
import { STREETS } from './streets';
import type { Axis, Signals } from './Signals';
import { Vehicle } from './Vehicle';

interface Lane {
  axis: Axis;
  way: 1 | -1;
  /** Where it runs: x on the avenue, z on the side street. */
  at: number;
  /** Cars stop here on red, measured along the lane. */
  stop: number;
  /** Metres per second when nothing is in the way. */
  pace: number;
  /** Metres between cars as they come into the picture. */
  gap: number;
}

interface Driver {
  car: Vehicle;
  lane: Lane;
  /** How far along the lane its middle is. */
  s: number;
  pace: number;
}

/** Something drivers stop for. */
export interface Obstacle {
  x: number;
  z: number;
  /** How far it reaches from there along x and along z. */
  w: number;
  d: number;
}

/** Traffic keeps right. */
const LANES: Lane[] = ([
  [1, 1.85],
  [1, 5.2],
  [-1, -1.85],
  [-1, -5.2],
] as const)
  .map(([way, at]): Lane => ({ axis: 'z', way, at, stop: -(STREETS.street + 1.2), pace: 12, gap: 34 }))
  .concat(([[1, -2.95], [-1, 2.95]] as const).map(([way, at]): Lane => ({ axis: 'x', way, at, stop: -(STREETS.avenue + 1.2), pace: 10, gap: 44 })));

const KINDS = { sedan: 9, suv: 6, cab: 5, van: 2, citybus: 1 };
const COLORS = ['#0d0e10', '#16181c', '#8f9498', '#c9cccd', '#e6e6e2', '#54585d', '#1b2a44', '#5d1216', '#2c3a34', '#6a5d4a', '#2f3b52'];

const WORK = ['#d9dad6', '#e6e6e2', '#8f9498', '#1b2a44', '#16181c'];

/** Cabs are yellow, and vans look like work. */
export function coat(type: string, random: Random): string {
  const dice = random();
  if (type === 'cab') return '#e0a313';
  const colors = type === 'van' ? WORK : COLORS;
  return colors[Math.floor(dice * colors.length)];
}

const REACH = STREETS.reach - 4;
/** Gentlest and hardest braking, and how briskly they pull away. */
const COMFORT = 3.2;
const HARDEST = 8;
const PULL = 2.4;
/** Seconds and metres they keep behind the one in front. */
const HEADWAY = 1.15;
const BUMPER = 2.1;
/** They look this far ahead for anything that is not traffic. */
const LOOK = 26;
const DAMAGE = 420;
const PLAYER_DAMAGE = 38;
/** Lighter than this is no reason to brake. */
const HEAVY = 25;

const turned = new Matrix();

/** Everyone who drives: through the crossing when it is green, and round nothing and nobody. */
export class Traffic {
  readonly drivers: Driver[] = [];
  private readonly lastSeen = new Map<Lane, number>();

  constructor(
    private readonly game: Game,
    private readonly signals: Signals,
    private readonly random: Random,
  ) {
    for (const lane of LANES) {
      for (let s = REACH - random() * 20; s > -REACH; s -= lane.gap * (0.6 + random() * 0.9)) {
        // Nobody starts the day in the middle of the crossing.
        if (Math.abs(s) > 19) this.enter(lane, s);
      }
      this.lastSeen.set(lane, lane.gap);
    }
  }

  update(dt: number, others: readonly Obstacle[]): void {
    const { drivers } = this;
    for (let i = drivers.length - 1; i >= 0; i--) {
      const d = drivers[i];
      // Taken away, or wrecked: no longer part of traffic.
      if (d.car.disposed || !d.car.driven) drivers.splice(i, 1);
    }
    const inWay = this.obstacles(others);
    for (const d of drivers) {
      const v = d.car.speed;
      const room = Math.max(0.1, this.room(d, inWay));
      const wish = BUMPER + Math.max(0, v * HEADWAY + (v * v) / (2 * Math.sqrt(PULL * COMFORT)));
      const a = Math.max(-HARDEST, PULL * (1 - (v / d.pace) ** 4 - (wish / room) ** 2));
      d.car.braking = a < -0.6 || (v < 0.3 && a < 0.4);
      d.car.speed = Math.max(0, v + a * dt);
      d.s += d.car.speed * dt;
      d.car.drive(this.place(d.lane, d.s));
      if (d.car.speed > 2) this.strike(d);
    }
    for (let i = drivers.length - 1; i >= 0; i--) {
      if (drivers[i].s < REACH) continue;
      this.game.entities.remove(drivers[i].car);
      drivers.splice(i, 1);
    }
    this.refill();
  }

  private place({ axis, way, at }: Lane, s: number): Vector3 {
    return axis === 'z' ? new Vector3(at, 0, s * way) : new Vector3(s * way, 0, at);
  }

  private enter(lane: Lane, s: number): void {
    const { game, random } = this;
    const type = lane.axis === 'x' ? pickWeighted({ ...KINDS, citybus: 0 }, random) : pickWeighted({ ...KINDS, citybus: Math.abs(lane.at) > 4 ? 1.4 : 0 }, random);
    const color = coat(type, random);
    const yaw = (lane.axis === 'x' ? Math.PI / 2 : 0) + (lane.way < 0 ? Math.PI : 0);
    const car = game.entities.add(new Vehicle(game.physics, game.views, type, this.place(lane, s), yaw, type === 'citybus' ? undefined : color));
    const pace = lane.pace * (0.86 + random() * 0.28) * (type === 'citybus' ? 0.8 : 1);
    // Nobody starts the day by running a red light.
    const line = lane.stop - s - car.length / 2;
    const held = line > 0 && this.signals.state(lane.axis).light !== 'green';
    car.speed = Math.min(pace * 0.9, held ? Math.sqrt(2 * COMFORT * line * 0.5) : Infinity);
    this.drivers.push({ car, lane, s, pace });
  }

  private refill(): void {
    for (const lane of LANES) {
      let last = Infinity;
      for (const d of this.drivers) if (d.lane === lane) last = Math.min(last, d.s);
      const gap = this.lastSeen.get(lane) ?? lane.gap;
      if (last + REACH < gap) continue;
      this.enter(lane, -REACH);
      this.lastSeen.set(lane, lane.gap * (0.55 + this.random() * 1.1));
    }
  }

  private obstacles(others: readonly Obstacle[]): Obstacle[] {
    const { player, entities } = this.game;
    const out = [...others];
    if (player.position.y < 3) out.push({ x: player.position.x, z: player.position.z, w: 0.5, d: 0.5 });
    for (const e of entities.all) {
      if (e.held || e.mass < HEAVY || !Number.isFinite(e.mass) || (e instanceof Vehicle && e.driven)) continue;
      const { center, half, rotation } = e.getBox();
      Matrix.FromQuaternionToRef(rotation, turned);
      const m = turned.m;
      const reach = (c: number) => Math.abs(m[c]) * half.x + Math.abs(m[4 + c]) * half.y + Math.abs(m[8 + c]) * half.z;
      if (center.y - reach(1) > 2.4) continue;
      out.push({ x: center.x, z: center.z, w: reach(0), d: reach(2) });
    }
    return out;
  }

  /** Metres to drive before something is in the way. */
  private room(d: Driver, inWay: readonly Obstacle[]): number {
    const { lane, car, s } = d;
    const nose = s + car.length / 2;
    let room = Infinity;
    for (const o of this.drivers) {
      if (o.lane !== lane || o.s <= s) continue;
      room = Math.min(room, o.s - o.car.length / 2 - nose + Math.max(0, o.car.speed ** 2 - 1) / (2 * HARDEST) + o.car.speed * 0.6);
    }
    const { light, left } = this.signals.state(lane.axis);
    const line = lane.stop - nose;
    // On amber, whoever can still stop does.
    if (line > -1 && (light === 'red' || (light === 'amber' && (line > car.speed ** 2 / (2 * COMFORT) || line > car.speed * left)))) room = Math.min(room, line + BUMPER * 0.7);
    for (const o of inWay) {
      const [along, across, long, wide] = lane.axis === 'z' ? [o.z * lane.way, o.x, o.d, o.w] : [o.x * lane.way, o.z, o.w, o.d];
      if (along < s || along - nose > LOOK || Math.abs(across - lane.at) > car.width / 2 + wide + 0.15) continue;
      room = Math.min(room, along - long - nose);
    }
    return room;
  }

  private strike({ car, lane }: Driver): void {
    const { game } = this;
    const { player } = game;
    const at = car.position;
    const near = (p: Vector3, reach: number) => {
      const [along, across] = lane.axis === 'z' ? [p.z - at.z, p.x - at.x] : [p.x - at.x, p.z - at.z];
      return Math.abs(along) < car.length / 2 + reach + 0.25 && Math.abs(across) < car.width / 2 + reach && p.y < at.y + car.tall * 0.8 + reach ? Math.sign(across) || 1 : 0;
    };
    const fling = (side: number, out: number, up: number, on: number) =>
      lane.axis === 'z' ? new Vector3(side * out, up, lane.way * on) : new Vector3(lane.way * on, up, side * out);
    const hard = Math.min(1, car.speed / 11);
    if (Math.abs(at.x) > 60 || Math.abs(at.z) > 60) return;
    for (const e of [...game.entities.all]) {
      if (e === car || car.struck.has(e) || e.disposed || e.held || e.mass > 400) continue;
      const side = near(e.position, 0.35);
      if (!side) continue;
      car.struck.add(e);
      if (e instanceof Enemy) {
        if (e.def.boss) continue;
        e.tumble();
      }
      e.launch(fling(side, 5 * hard, 5 * hard, car.speed * 1.1), Vector3.Zero(), 0);
      game.events.emit('thud', { point: e.position.clone(), strength: 0.4 * hard });
      game.hit(e, DAMAGE * hard);
    }
    const side = player.alive ? near(player.position, player.radius) : 0;
    if (!side) return;
    if (!car.struck.has(player)) {
      car.struck.add(player);
      player.hurt(PLAYER_DAMAGE * hard, fling(side, 8, 5, car.speed * 0.8));
      game.events.emit('thud', { point: player.position.clone(), strength: 0.6 * hard });
    }
    player.nudge(fling(side, 2.4, 0, 0));
  }
}

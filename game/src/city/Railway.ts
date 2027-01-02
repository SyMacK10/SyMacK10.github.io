import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import type { BodyView } from '../entities/BodyView';
import { Enemy } from '../entities/Enemy';
import type { Game } from '../Game';
import { COLLIDES, Layer } from '../physics/PhysicsWorld';
import type { Glow } from './dressing';
import { RAILCAR } from './models';
import { ends, type Grid } from './streets';
import { RAIL } from './rail';

/** Seconds into the day when each track's first train enters, and how long until the next. */
const TIMETABLE = [
  { way: 1, first: 1, every: 47 },
  { way: -1, first: 24, every: 53 },
] as const;
const CARS = 4;
const PITCH = RAILCAR.length + 0.5;
const SPEED = 13;
/** This far from the player it sounds its horn. */
const HEARD = 75;
/** Seconds that a train stands at a platform, and how hard it brakes before. */
const STAY = 11;
const BRAKE = 2.6;
const DAMAGE = 450;
const PLAYER_DAMAGE = 42;

export interface Platform {
  x0: number;
  x1: number;
  /** Towards the track. */
  edge: number;
  back: number;
  top: number;
}

interface Carriage {
  view: BodyView;
  body: PhysicsBody;
}

interface Train {
  carriages: Carriage[];
  s: number;
  heard: boolean;
  hit: Set<unknown>;
  speed: number;
  /** Seconds it still stands for. */
  stands: number;
}

/** Trains overhead, by the clock. Nobody up there gets out of their way in time without knowing it. */
export class Railway {
  private readonly trains: (Train | null)[] = [null, null];
  private readonly next: number[] = TIMETABLE.map((t) => t.first);
  private readonly shape: PhysicsShapeBox;
  private time = 0;
  /** Trains on the first track stop here, if anywhere. */
  private platform: Platform | null = null;
  /** Where each track begins and ends, along its own way. */
  private readonly runs: { from: number; to: number }[];

  constructor(
    private readonly game: Game,
    grid: Grid,
  ) {
    const { west, east } = ends(grid);
    const spare = (CARS * PITCH) / 2;
    this.runs = TIMETABLE.map(({ way }) => (way > 0 ? { from: west - spare, to: east + spare } : { from: -east - spare, to: -west + spare }));
    const { width, height, length } = RAILCAR;
    this.shape = new PhysicsShapeBox(new Vector3(0, height / 2 + 0.2, 0), Quaternion.Identity(), new Vector3(width, height - 0.4, length), game.scene);
    this.shape.filterMembershipMask = Layer.Giant;
    this.shape.filterCollideMask = COLLIDES[Layer.Giant];
  }

  update(dt: number): void {
    this.time += dt;
    TIMETABLE.forEach(({ way, every }, i) => {
      let train = this.trains[i];
      if (!train && this.time >= this.next[i]) {
        train = this.trains[i] = this.enter(i);
        this.next[i] += every;
      }
      if (!train) return;
      const { to } = this.runs[i];
      this.roll(i, train, dt);
      const { x } = this.game.player.position;
      if (!train.heard && train.s > x * way - HEARD) {
        train.heard = true;
        this.game.events.emit('train', { x: 0, at: new Vector3(x, RAIL.top, RAIL.tracks[i]) });
      }
      train.carriages.forEach(({ body }, k) => body.setTargetTransform(this.place(i, train.s - k * PITCH), this.heading(way)));
      this.strike(i, train);
      if (train.s - (CARS - 1) * PITCH < to) return;
      this.leave(train);
      this.trains[i] = null;
    });
  }

  /** No train sets out for this long. Those on their way go on. */
  hold(seconds: number): void {
    this.next.forEach((at, i) => (this.next[i] = Math.max(at, this.time + seconds)));
  }

  /** From now on the next train on the track beside it stops at this platform. */
  stopAt(platform: Platform): void {
    this.platform = platform;
  }

  /** Where along the street the front of a train comes to stand, and how far the middle of it is. */
  private get halt(): number {
    return this.platform ? this.platform.x1 - RAILCAR.length / 2 : Infinity;
  }

  /** Where to get on. */
  get door(): number {
    return this.platform ? (this.platform.x0 + this.platform.x1) / 2 : 0;
  }

  /** Whether a train stands at the platform, and if not, in how many seconds the next one will. */
  get due(): { waits: boolean; next: number } {
    const train = this.trains[0];
    const { from } = this.runs[0];
    // Braking from full speed takes twice as long as driving on.
    const slow = SPEED / BRAKE / 2;
    if (train && train.s <= this.halt + 0.01 && train.stands > 0) return { waits: train.speed === 0, next: (this.halt - train.s) / SPEED + slow };
    return { waits: false, next: Math.max(0, this.next[0] - this.time) + (this.halt - from) / SPEED + slow };
  }

  /** Whether someone here can step on board. */
  boards(p: Vector3): boolean {
    const { platform } = this;
    if (!platform || !this.due.waits) return false;
    return p.x > platform.x0 && p.x < platform.x1 && p.z > platform.back && p.z < RAIL.tracks[0] + RAILCAR.width / 2 && p.y > platform.top - 0.2 && p.y < platform.top + RAILCAR.height;
  }

  private roll(track: number, train: Train, dt: number): void {
    const left = track === 0 ? this.halt - train.s : Infinity;
    // Too late to stop for what is already half past.
    const stops = train.stands > 0 && left >= -0.01 && (left > (SPEED * SPEED) / (2 * BRAKE) - 1 || train.speed < SPEED);
    if (!stops) train.speed = Math.min(SPEED, train.speed + BRAKE * dt);
    else if (left < 0.02) {
      train.speed = 0;
      train.stands -= dt;
    } else train.speed = Math.min(SPEED, Math.sqrt(2 * BRAKE * left) + 0.02);
    train.s += Math.min(train.speed * dt, stops ? Math.max(0, left) : Infinity);
  }

  shine(out: Glow[]): void {
    this.trains.forEach((train, i) => {
      if (!train) return;
      const { way } = TIMETABLE[i];
      const at = this.place(i, train.s + RAILCAR.length / 2);
      for (const dz of [-1, 1]) out.push({ at: [at.x, at.y + 0.96, at.z + dz], color: '#fff2da', size: 5, strength: 0.9, way: [way, 0, 0] });
    });
  }

  dispose(): void {
    for (const t of this.trains) if (t) this.leave(t);
    this.shape.dispose();
  }

  private place(track: number, s: number): Vector3 {
    return new Vector3(s * TIMETABLE[track].way, RAIL.top, RAIL.tracks[track]);
  }

  private heading(way: number): Quaternion {
    return Quaternion.RotationYawPitchRoll((way * Math.PI) / 2, 0, 0);
  }

  private enter(track: number): Train {
    const { scene, views } = this.game;
    const s = this.runs[track].from;
    const carriages = Array.from({ length: CARS }, (_, k) => {
      const view = views.prop('railcar', { model: 'railcar' }, this.place(track, s - k * PITCH));
      view.mesh.rotationQuaternion = this.heading(TIMETABLE[track].way);
      view.mesh.computeWorldMatrix(true);
      const body = new PhysicsBody(view.mesh, PhysicsMotionType.ANIMATED, false, scene);
      body.shape = this.shape;
      return { view, body };
    });
    return { carriages, s, heard: false, hit: new Set(), speed: SPEED, stands: STAY };
  }

  private strike(track: number, train: Train): void {
    // It pushes nobody over while it stands.
    if (train.speed < 1) return;
    const { game } = this;
    const { way } = TIMETABLE[track];
    const z = RAIL.tracks[track];
    const head = train.s + RAILCAR.length / 2;
    const tail = train.s - (CARS - 0.5) * PITCH;
    const within = (p: Vector3, reach: number) => {
      const s = p.x * way;
      return s < head + 0.5 && s > tail && Math.abs(p.z - z) < RAILCAR.width / 2 + reach && p.y > RAIL.top - 0.2 && p.y < RAIL.top + RAILCAR.height + reach;
    };
    for (const e of [...game.entities.all]) {
      if (train.hit.has(e) || e.disposed || e.held || e.mass > 2000 || !within(e.position, 0.4)) continue;
      train.hit.add(e);
      if (e instanceof Enemy) e.tumble();
      e.launch(new Vector3(way * 14, 6, Math.sign(e.position.z - z) * 7), Vector3.Zero(), 0);
      game.hit(e, DAMAGE);
    }
    const { player } = game;
    if (!within(player.position, player.radius)) return;
    const side = player.position.z < z ? -1 : 1;
    if (!train.hit.has(player)) {
      train.hit.add(player);
      player.hurt(PLAYER_DAMAGE, new Vector3(way * 9, 5, side * 9));
    }
    player.nudge(new Vector3(0, 0, side * 3));
  }

  private leave(train: Train): void {
    for (const { view, body } of train.carriages) {
      body.dispose();
      view.dispose();
    }
  }
}

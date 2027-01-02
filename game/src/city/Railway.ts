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
import { STREETS } from './streets';
import { RAIL } from './rail';

/** Seconds into the day when each track's first train enters, and how long until the next. */
const TIMETABLE = [
  { way: 1, first: 1, every: 47 },
  { way: -1, first: 24, every: 53 },
] as const;
const CARS = 4;
const PITCH = RAILCAR.length + 0.5;
const SPEED = 13;
const REACH = STREETS.reach + (CARS * PITCH) / 2;
/** This far from the crossing it sounds its horn. */
const HEARD = -75;
const DAMAGE = 450;
const PLAYER_DAMAGE = 42;

interface Carriage {
  view: BodyView;
  body: PhysicsBody;
}

interface Train {
  carriages: Carriage[];
  s: number;
  hit: Set<unknown>;
}

/** Trains overhead, by the clock. Nobody up there gets out of their way in time without knowing it. */
export class Railway {
  private readonly trains: (Train | null)[] = [null, null];
  private readonly next: number[] = TIMETABLE.map((t) => t.first);
  private readonly shape: PhysicsShapeBox;
  private time = 0;

  constructor(private readonly game: Game) {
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
      const before = train.s;
      train.s += SPEED * dt;
      if (before < HEARD && train.s >= HEARD) this.game.events.emit('train', { x: 0, at: new Vector3(0, RAIL.top, RAIL.tracks[i]) });
      train.carriages.forEach(({ body }, k) => body.setTargetTransform(this.place(i, train.s - k * PITCH), this.heading(way)));
      this.strike(i, train);
      if (train.s - (CARS - 1) * PITCH < REACH) return;
      this.leave(train);
      this.trains[i] = null;
    });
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
    const s = -REACH;
    const carriages = Array.from({ length: CARS }, (_, k) => {
      const view = views.prop('railcar', { model: 'railcar' }, this.place(track, s - k * PITCH));
      view.mesh.rotationQuaternion = this.heading(TIMETABLE[track].way);
      view.mesh.computeWorldMatrix(true);
      const body = new PhysicsBody(view.mesh, PhysicsMotionType.ANIMATED, false, scene);
      body.shape = this.shape;
      return { view, body };
    });
    return { carriages, s, hit: new Set() };
  }

  private strike(track: number, train: Train): void {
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

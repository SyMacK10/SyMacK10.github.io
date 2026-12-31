import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import type { TrainDef } from '../data';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import type { BodyView } from '../entities/BodyView';
import type { Game } from '../Game';
import { COLLIDES, Layer } from '../physics/PhysicsWorld';

const SIZE = new Vector3(3, 3.7, 19.8);
const SPEED = 34;
/** The track flashes for this long before the train enters the district. */
const WARNING = 2.4;
/** It starts and ends this far outside the district. */
const RUN_UP = 24;
const DAMAGE = 450;
const PLAYER_DAMAGE = 42;

interface Train {
  view: BodyView;
  body: PhysicsBody;
  shape: PhysicsShapeBox;
  z: number;
  hit: Set<unknown>;
}

interface Track {
  def: TrainDef;
  strip: Mesh;
  train: Train | null;
  /** When the next one enters. */
  next: number;
  warned: boolean;
}

/** Trains on a fixed timetable: the same ones, at the same second, every day. They stop for nobody. */
export class Trains {
  /** Seconds since arriving in the district. */
  time = 0;
  private readonly tracks: Track[];
  private readonly material: StandardMaterial;

  constructor(
    private readonly game: Game,
    defs: readonly TrainDef[],
    private readonly length: number,
  ) {
    const { scene } = game;
    const m = new StandardMaterial('track-warning', scene);
    m.disableLighting = true;
    m.emissiveColor = new Color3(1, 0.2, 0.12);
    m.transparencyMode = Material.MATERIAL_ALPHABLEND;
    this.material = m;
    this.tracks = defs.map((def) => {
      const strip = CreateBox('track-warning', { width: SIZE.x + 0.8, height: 0.02, depth: length }, scene);
      strip.position.set(def.x, 0.07, length / 2);
      strip.material = m;
      strip.isPickable = false;
      strip.setEnabled(false);
      return { def, strip, train: null, next: def.first, warned: false };
    });
  }

  /** Seconds until the next train on this track; 0 while one is passing. */
  due(i: number): number {
    const t = this.tracks[i];
    return t.train ? 0 : t.next - this.time;
  }

  update(dt: number): void {
    this.time += dt;
    for (const t of this.tracks) {
      const left = t.next - this.time;
      if (!t.warned && left < WARNING) {
        t.warned = true;
        this.game.events.emit('train', { x: t.def.x });
      }
      t.strip.setEnabled(t.warned);
      if (t.warned) t.strip.visibility = 0.22 + 0.2 * Math.sin(this.time * 14);
      if (left <= 0 && !t.train) t.train = this.enter(t);
      if (t.train) this.drive(t, t.train, dt);
    }
  }

  dispose(): void {
    for (const t of this.tracks) {
      if (t.train) this.leave(t.train);
      t.strip.dispose();
    }
    this.material.dispose();
  }

  private enter({ def }: Track): Train {
    const { scene } = this.game;
    const z = def.way > 0 ? -RUN_UP : this.length + RUN_UP;
    const view = this.game.views.prop('train', { model: 'train' }, new Vector3(def.x, SIZE.y / 2 + 0.05, z));
    view.mesh.rotationQuaternion = Quaternion.Identity();
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), SIZE, scene);
    shape.filterMembershipMask = Layer.Giant;
    shape.filterCollideMask = COLLIDES[Layer.Giant];
    view.mesh.computeWorldMatrix(true);
    const body = new PhysicsBody(view.mesh, PhysicsMotionType.ANIMATED, false, scene);
    body.shape = shape;
    return { view, body, shape, z, hit: new Set() };
  }

  private drive(track: Track, train: Train, dt: number): void {
    const { def } = track;
    train.z += def.way * SPEED * dt;
    train.body.setTargetTransform(new Vector3(def.x, SIZE.y / 2 + 0.05, train.z), Quaternion.Identity());
    this.strike(def, train);
    if (def.way > 0 ? train.z < this.length + RUN_UP : train.z > -RUN_UP) return;
    this.leave(train);
    track.train = null;
    track.warned = false;
    track.next += def.every;
  }

  private strike(def: TrainDef, train: Train): void {
    const { game } = this;
    const within = (p: Vector3, reach: number) =>
      Math.abs(p.x - def.x) < SIZE.x / 2 + reach && Math.abs(p.z - train.z) < SIZE.z / 2 + reach + 0.6 && p.y < SIZE.y + reach;
    const aside = (p: Vector3) => (p.x < def.x ? -1 : 1);
    for (const e of [...game.entities.all] as Entity[]) {
      if (train.hit.has(e) || e.disposed || e.held || !Number.isFinite(e.mass) || !within(e.position, 0.4)) continue;
      train.hit.add(e);
      if (e.mass > 2000) continue;
      if (e instanceof Enemy) {
        if (e.def.boss) continue;
        e.tumble();
      }
      e.launch(new Vector3(aside(e.position) * 9, 7, def.way * 17), Vector3.Zero(), 0);
      game.events.emit('thud', { point: e.position.clone(), strength: 0.5 });
      game.hit(e, DAMAGE);
    }
    const { player } = game;
    const p = player.position;
    if (!within(p, player.radius)) return;
    const side = aside(p);
    if (!train.hit.has(player)) {
      train.hit.add(player);
      player.hurt(PLAYER_DAMAGE, new Vector3(side * 13, 6, def.way * 8));
    }
    player.nudge(new Vector3(side * 3, 0, 0));
  }

  private leave(train: Train): void {
    train.body.dispose();
    train.shape.dispose();
    train.view.dispose();
  }
}

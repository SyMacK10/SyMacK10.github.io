import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsShapeCapsule } from '@babylonjs/core/Physics/v2/physicsShape';
import { ENEMIES, lookup, type EnemyDef } from '../data';
import { clamp, wrapAngle } from '../core/math';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { FlowField } from '../world/FlowField';
import { Entity } from './Entity';
import { EntityView, type ViewFactory } from './EntityView';
import type { Player } from './Player';
import type { Projectiles } from './Projectiles';

/** What an enemy needs to know about the rest of the game. */
export interface EnemyContext {
  player: Player;
  flow: FlowField;
  projectiles: Projectiles;
  /** Limits how many enemies fire at once, so a crowd is survivable. */
  requestShot(): boolean;
}

type State = 'stand' | 'tumble' | 'rise' | 'dead';

const ALERT = new Color3(1, 0.95, 0.4);
const DEAD = new Color3(0.2, 0.2, 0.22);
const SIGHT_INTERVAL = 0.2;
const RISE_TIMEOUT = 1.5;

export class Enemy extends Entity {
  readonly def: EnemyDef;
  state: State = 'stand';

  private timer = 0;
  private sightTimer = Math.random() * SIGHT_INTERVAL;
  private seesPlayer = false;
  private cooldown: number;
  private windup = 0;
  private strafe = Math.random() < 0.5 ? -1 : 1;
  private strafeTimer = 0;
  private readonly wish = new Vector3();
  private readonly v = new Vector3();

  constructor(
    physics: PhysicsWorld,
    views: ViewFactory,
    type: string,
    /** Where its feet go. */
    floor: Vector3,
  ) {
    const def = lookup(ENEMIES, type, 'enemy');
    const { radius, height } = def;
    const archetype = views.archetype(
      type,
      [
        { kind: 'capsule', radius, height },
        { kind: 'box', size: [0.5, 0.16, 0.24], offset: [0, 0.5, 0.28], shade: 0.25 },
      ],
      def.color,
    );
    const view = new EntityView(views, archetype, type, floor.add(new Vector3(0, height / 2 + 0.02, 0)));
    const end = height / 2 - radius;
    const shape = new PhysicsShapeCapsule(new Vector3(0, -end, 0), new Vector3(0, end, 0), radius, views.scene);
    shape.material = { friction: def.friction, restitution: def.restitution };
    super(physics, {
      kind: 'enemy',
      type,
      view,
      shape,
      weight: def.weight,
      health: def.health,
      half: new Vector3(radius, height / 2, radius),
      boxCenter: Vector3.Zero(),
      layer: Layer.Enemy,
      angularDamping: 2,
    });
    this.def = def;
    this.cooldown = def.shotCooldown * (0.5 + Math.random());
    this.setRotationLocked(true);
  }

  /** Dead bodies finish tumbling, then the game removes them. */
  get expired(): boolean {
    return this.state === 'dead' && this.timer <= 0;
  }

  override onGrabbed(): void {
    super.onGrabbed();
    this.tumble();
    const a = Math.random() * Math.PI * 2;
    this.body.setAngularVelocity(new Vector3(Math.cos(a) * 5, 1, Math.sin(a) * 5));
  }

  override onReleased(): void {
    super.onReleased();
    if (this.state !== 'dead') this.tumble();
  }

  /** Let go of balance and become an ordinary physics body. */
  tumble(): void {
    if (this.state === 'dead') return;
    if (this.state !== 'tumble') this.setRotationLocked(false);
    this.state = 'tumble';
    this.timer = this.def.recoverDelay;
    this.windup = 0;
  }

  die(): void {
    if (this.state === 'dead') return;
    this.tumble();
    this.state = 'dead';
    this.timer = this.def.corpseTime;
    // Without a weight it can no longer be grabbed. The body keeps the mass it already has.
    this.weight = undefined;
    this.body.setGravityFactor(1);
  }

  think(dt: number, ctx: EnemyContext): void {
    if (this.state === 'dead') {
      this.timer -= dt;
      return;
    }
    if (this.held) return;
    if (this.state === 'tumble') this.waitToSettle(dt);
    else if (this.state === 'rise') this.rise(dt);
    else this.fight(dt, ctx);
  }

  protected override tint(): Color3 {
    if (this.state === 'dead') return DEAD;
    return this.windup > 0 ? ALERT : super.tint();
  }

  protected override tintAmount(): number {
    if (this.state === 'dead') return 0.85;
    return this.windup > 0 ? 0.9 : super.tintAmount();
  }

  private waitToSettle(dt: number): void {
    const settled = this.velocity(this.v).lengthSquared() < 1;
    this.timer = settled ? this.timer - dt : this.def.recoverDelay;
    if (this.timer <= 0) {
      this.state = 'rise';
      this.timer = RISE_TIMEOUT;
    }
  }

  /** Swing the capsule back upright with physics, then lock its balance again. */
  private rise(dt: number): void {
    this.timer -= dt;
    const up = Vector3.Up().applyRotationQuaternionInPlace(this.view.mesh.rotationQuaternion ?? Quaternion.Identity());
    if (up.y > 0.98 || this.timer <= 0) {
      const p = this.position.clone();
      if (up.y <= 0.98) {
        const floor = this.physics.raycast(p, p.add(new Vector3(0, -3, 0)), Layer.World);
        if (floor) p.y = floor.point.y + this.def.height / 2 + 0.02;
      }
      this.teleport(p, Quaternion.RotationYawPitchRoll(this.yaw(), 0, 0));
      this.setRotationLocked(true);
      this.body.setAngularVelocity(Vector3.Zero());
      this.state = 'stand';
      return;
    }
    const axis = Vector3.Cross(up, Vector3.UpReadOnly);
    if (axis.lengthSquared() < 1e-4) axis.set(1, 0, 0); // Exactly upside down.
    this.body.setAngularVelocity(axis.normalize().scaleInPlace(7));
  }

  private fight(dt: number, ctx: EnemyContext): void {
    const def = this.def;
    const target = ctx.player.position;
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    const range = Math.hypot(dx, dz);

    this.sightTimer -= dt;
    if (this.sightTimer <= 0) {
      this.sightTimer = SIGHT_INTERVAL;
      this.seesPlayer = !this.physics.raycast(this.eye(), target, Layer.World);
    }

    this.wish.setAll(0);
    if (this.windup > 0) {
      // Plant the feet to shoot: the pause is the player's cue to dodge.
    } else if (this.seesPlayer && range < def.preferredRange) {
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeTimer = 1 + Math.random() * 2;
        this.strafe = -this.strafe;
      }
      const side = (0.5 * this.strafe) / (range || 1);
      this.wish.set(dz * side, 0, -dx * side);
    } else {
      ctx.flow.direction(this.position, this.wish);
    }
    this.steer(dt, Math.atan2(dx, dz), range);
    this.shoot(dt, ctx, range);
  }

  private steer(dt: number, faceYaw: number, range: number): void {
    const def = this.def;
    const v = this.velocity(this.v);
    // In the air there is nothing to push against.
    const grip = Math.abs(v.y) > 3 ? 0.1 : 1;
    const step = def.acceleration * grip * dt;
    const ax = this.wish.x * def.moveSpeed - v.x;
    const az = this.wish.z * def.moveSpeed - v.z;
    const gap = Math.hypot(ax, az);
    const k = gap > step ? step / gap : 1;
    v.x += ax * k;
    v.z += az * k;
    this.body.setLinearVelocity(v);

    const moving = this.wish.lengthSquared() > 0.01;
    const yaw = this.seesPlayer || !moving || range < 2 ? faceYaw : Math.atan2(this.wish.x, this.wish.z);
    this.body.setAngularVelocity(new Vector3(0, clamp(wrapAngle(yaw - this.yaw()) * 10, -9, 9), 0));
  }

  private shoot(dt: number, ctx: EnemyContext, range: number): void {
    const def = this.def;
    if (this.windup > 0) {
      this.windup -= dt;
      if (this.windup > 0) return;
      this.cooldown = def.shotCooldown * (0.75 + Math.random() * 0.5);
      const from = this.eye();
      const aim = ctx.player.position.subtract(from);
      const spread = () => (Math.random() - 0.5) * 2 * def.shotSpread * aim.length();
      aim.addInPlaceFromFloats(spread(), spread(), spread());
      aim.normalize();
      ctx.projectiles.fire(from.addInPlace(aim.scale(def.radius + 0.1)), aim.scale(def.shotSpeed), def.shotDamage);
      return;
    }
    this.cooldown -= dt;
    if (this.cooldown <= 0 && this.seesPlayer && range < def.shootRange && ctx.requestShot()) {
      this.windup = def.shotWindup;
    }
  }

  private eye(): Vector3 {
    return this.position.add(new Vector3(0, 0.45, 0));
  }

  private yaw(): number {
    const q = this.view.mesh.rotationQuaternion ?? Quaternion.Identity();
    return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  }
}

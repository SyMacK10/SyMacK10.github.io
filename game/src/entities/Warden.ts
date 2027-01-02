import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsShapeCapsule } from '@babylonjs/core/Physics/v2/physicsShape';
import { clamp, damp, wrapAngle } from '../core/math';
import type { BossDef, WardenDef } from '../data';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { EnemyContext } from './Enemy';
import { Entity } from './Entity';
import type { ViewFactory } from './EntityView';
import { WardenView } from './WardenView';

type Mode = 'landing' | 'walk' | 'stomp' | 'leap' | 'broken';

const SKY = 60;
const LAND_TIME = 1.3;
const LEAP_TIME = 0.8;
/** Farther away than this, walking is no threat: jump instead. */
const LEAP_RANGE = 30;
const STUCK_TIME = 1.5;
/** It strides over anything lower than this. */
const CLEARANCE = 3.6;
const LAND_RADIUS = 5;
/** Space around its middle that the player is kept out of. */
const LEG_ROOM = 1.1;

/** Hardest it can be hit in a second, however much is thrown at once. */
const PER_SECOND = 650;
const KNEEL = 1.7;
const CALL_EVERY = 4.5;
/** Pulled off its feet, it flies at least this fast. */
const THROW_SPEED = 27;

/**
 * The mech that comes at full heat. Until the last tier nothing can hurt or lift it: run.
 * After that it can be broken, pulled off its feet in three pulls, and thrown.
 */
export class Warden extends Entity {
  readonly info: BossDef;
  /** Out of strength, on its knees: the finisher can begin. */
  broken = false;
  /** How far the three pulls have got, 0 to 3. */
  pulled = 0;
  /** Torn off its feet: from here on it is a very large prop. */
  loose = false;
  private free = false;
  /** In pieces. */
  apart = false;
  private budget = PER_SECOND;
  private sink = 0;
  private jolt = 0;
  private callTimer = 1;
  private mode: Mode = 'landing';
  private timer = LAND_TIME;
  private stompTimer = 1;
  private mortarTimer = 2.5;
  private phase = 0;
  private stride = 0;
  private lift = 0;
  private stuck = 0;
  private yaw = Math.PI;
  private leaving = false;
  private marked = false;
  private readonly landing = new Vector3();
  private readonly at = new Vector3();
  private readonly look: WardenView;

  constructor(
    physics: PhysicsWorld,
    views: ViewFactory,
    private readonly def: WardenDef,
    /** Where it comes down. */
    ground: Vector3,
    /** Only the last tier of the power tree can hurt it. */
    private readonly mortal = false,
  ) {
    const half = def.height / 2;
    const at = ground.add(new Vector3(0, half + SKY, 0));
    const view = new WardenView(views, at, half);
    const end = half - def.radius;
    const shape = new PhysicsShapeCapsule(new Vector3(0, -end, 0), new Vector3(0, end, 0), def.radius, views.scene);
    super(physics, {
      kind: 'enemy',
      type: 'warden',
      view,
      shape,
      weight: def.weight,
      health: def.health,
      half: new Vector3(def.radius, half, def.radius),
      boxCenter: Vector3.Zero(),
      layer: Layer.Giant,
      motion: PhysicsMotionType.ANIMATED,
    });
    this.look = view;
    this.info = def;
    this.landing.copyFrom(ground);
    this.at.copyFrom(at);
  }

  /** Out of sight after leaving. */
  get gone(): boolean {
    return this.leaving && this.mode === 'leap' && this.timer <= 0;
  }

  get onGround(): boolean {
    return this.mode === 'walk' || this.mode === 'stomp';
  }

  get open(): boolean {
    return this.broken;
  }

  /** Thrown over the side, or in pieces. */
  get fallen(): boolean {
    return this.apart || (this.free && this.position.y < -9);
  }

  override get liftable(): boolean {
    return this.broken;
  }

  /** Never fatal: at the end of its strength it goes down on its knees. */
  override damage(amount: number): boolean {
    if (!this.mortal || this.broken || this.leaving) return false;
    const all = !Number.isFinite(amount);
    const hit = all ? this.health : Math.min(amount, this.def.maxHit, this.budget);
    if (hit <= 0) return false;
    if (!all) this.budget -= hit;
    super.damage(Math.min(hit, this.health - 1));
    if (this.health > 1) return false;
    this.broken = true;
    this.mode = 'broken';
    this.stride = 0;
    return false;
  }

  /** One of the three pulls is done. */
  onPull(): void {
    this.jolt = 1;
    if (this.pulled >= 3) this.loose = true;
  }

  /** Work on it where it kneels: `share` of the three pulls. True when one more of them is done. */
  rend(share: number): boolean {
    if (!this.broken || this.free || this.apart) return false;
    const before = Math.floor(this.pulled);
    this.pulled = Math.min(3, this.pulled + share);
    if (Math.floor(this.pulled) === before) return false;
    this.jolt = 1;
    this.apart = this.pulled >= 3;
    return true;
  }

  override onGrabbed(): void {
    if (!this.free) {
      this.free = true;
      this.body.setMotionType(PhysicsMotionType.DYNAMIC);
      this.setRotationLocked(false);
    }
    super.onGrabbed();
  }

  override launch(velocity: Vector3, curve: Vector3, curveTime: number): void {
    const speed = velocity.length();
    super.launch(speed > 0 ? velocity.scale(Math.max(1, THROW_SPEED / speed)) : velocity, curve, curveTime);
  }

  /** Jump out of the district. */
  leave(): void {
    this.leaving = true;
    this.leap();
  }

  think(dt: number, ctx: EnemyContext): void {
    this.timer -= dt;
    this.budget = Math.min(PER_SECOND, this.budget + PER_SECOND * dt);
    if (this.free) {
      this.sink = Math.max(0, this.sink - dt * 2);
      this.look.pose(this.phase, 0, 0, this.sink);
      return;
    }
    const { at, landing, def } = this;
    const half = def.height / 2;
    const player = ctx.player.position;
    switch (this.mode) {
      case 'landing': {
        if (!this.marked) {
          this.marked = true;
          ctx.telegraphs.add(landing, LAND_RADIUS, LAND_TIME, () => this.land(ctx));
        }
        const t = clamp(this.timer / LAND_TIME, 0, 1);
        at.set(landing.x, landing.y + half + SKY * t * t, landing.z);
        break;
      }
      case 'leap':
        at.y += (SKY / LEAP_TIME) * dt * 1.4;
        if (this.timer <= 0 && !this.leaving) this.comeDown(ctx);
        break;
      case 'stomp':
        this.lift = clamp(this.lift + dt * 3, 0, 1);
        break;
      case 'broken':
        this.kneel(dt, ctx);
        break;
      default:
        this.walk(dt, ctx, player);
    }
    if (this.mode !== 'stomp') this.lift = Math.max(0, this.lift - dt * 9);
    if (this.onGround || this.broken) this.shove(ctx);
    this.look.pose(this.phase, this.stride, this.lift, this.sink);
    this.body.setTargetTransform(at, Quaternion.RotationYawPitchRoll(this.yaw, 0, 0));
  }

  protected override tintAmount(): number {
    return Math.max(super.tintAmount() * 0.5, this.mode === 'stomp' ? 0.12 : 0, this.broken && !this.free ? 0.1 : 0);
  }

  /** Down, but calling for help. Each pull leaves it leaning further. */
  private kneel(dt: number, ctx: EnemyContext): void {
    this.sink += (KNEEL - this.sink) * damp(4, dt);
    this.jolt = Math.max(0, this.jolt - dt * 1.6);
    const { at, def } = this;
    const from = new Vector3(at.x, at.y - def.height / 2 + CLEARANCE, at.z);
    const floor = this.physics.raycast(from, from.add(new Vector3(0, -SKY, 0)), Layer.World);
    const y = (floor?.point.y ?? 0) + def.height / 2 + this.pulled * 0.35 + this.jolt * 0.5;
    at.y += (y - at.y) * damp(8, dt);
    this.callTimer -= dt;
    if (this.callTimer <= 0) this.callTimer = ctx.call(2, 3) ? CALL_EVERY : 1;
  }

  private walk(dt: number, ctx: EnemyContext, player: Vector3): void {
    const { at, def } = this;
    const dx = player.x - at.x;
    const dz = player.z - at.z;
    const range = Math.hypot(dx, dz);
    this.yaw = wrapAngle(this.yaw + clamp(wrapAngle(Math.atan2(dx, dz) - this.yaw), -def.turnSpeed * dt, def.turnSpeed * dt));
    this.stompTimer -= dt;
    this.mortarTimer -= dt;

    let moving = 0;
    if (range > def.preferredRange * 0.6) {
      const step = def.moveSpeed * dt;
      const ground = at.y - def.height / 2;
      const chest = new Vector3(at.x, ground + CLEARANCE + 1, at.z);
      const sx = Math.sin(this.yaw);
      const sz = Math.cos(this.yaw);
      const free = (x: number, z: number) =>
        this.physics.sphereCast(chest, chest.add(new Vector3(x * 1.2, 0, z * 1.2)), 0.9, Layer.World) >= 1;
      // Straight ahead, or along whatever is in the way.
      if (free(sx, sz)) moving = this.shift(sx * step, sz * step);
      else if (free(Math.sign(dx), 0) && Math.abs(dx) > 1) moving = this.shift(Math.sign(dx) * step, 0);
      else if (free(0, Math.sign(dz)) && Math.abs(dz) > 1) moving = this.shift(0, Math.sign(dz) * step);
      this.stuck = moving > 0 ? Math.max(0, this.stuck - dt) : this.stuck + dt;
    }
    const before = Math.floor(this.phase / Math.PI);
    this.stride += ((moving > 0 ? 1 : 0) - this.stride) * damp(6, dt);
    this.phase += dt * 4.2 * this.stride;
    if (Math.floor(this.phase / Math.PI) !== before) ctx.thud(this.foot(), 0.35);

    const top = new Vector3(at.x, at.y - def.height / 2 + CLEARANCE, at.z);
    const floor = this.physics.raycast(top, top.add(new Vector3(0, -CLEARANCE * 2, 0)), Layer.World);
    if (floor) at.y += (floor.point.y + def.height / 2 - at.y) * damp(7, dt);

    if (range > LEAP_RANGE || this.stuck > STUCK_TIME) this.leap();
    else if (range < def.preferredRange && this.stompTimer <= 0) this.stomp(ctx);
    else if (range > def.preferredRange && this.mortarTimer <= 0) this.mortar(ctx);
  }

  /** Nobody stands inside a leg. */
  private shove({ player }: EnemyContext): void {
    const away = player.position.subtract(this.at);
    const low = away.y < -this.def.height / 2 + CLEARANCE;
    away.y = 0;
    const gap = away.length() - LEG_ROOM - player.radius;
    if (gap < 0 && low) player.nudge(away.normalize().scaleInPlace(Math.min(6, -gap * 12)));
  }

  private shift(x: number, z: number): number {
    this.at.x += x;
    this.at.z += z;
    return 1;
  }

  private stomp(ctx: EnemyContext): void {
    const { def } = this;
    this.mode = 'stomp';
    this.stride = 0;
    this.stompTimer = def.stompCooldown + def.stompWindup;
    const target = ctx.player.position;
    const away = new Vector3(target.x - this.at.x, 0, target.z - this.at.z);
    const reach = Math.min(away.length(), 3);
    const ground = this.foot().addInPlace(away.normalize().scaleInPlace(reach));
    ctx.telegraphs.add(ground, def.stompRadius, def.stompWindup, () => {
      if (this.disposed || this.mode !== 'stomp') return;
      this.mode = 'walk';
      this.pound(ctx, ground, def.stompRadius, def.stompDamage);
    });
  }

  private mortar(ctx: EnemyContext): void {
    const { def } = this;
    this.mortarTimer = def.mortarCooldown;
    const { seen: position, velocity } = ctx.player;
    // Lead the target a little: standing still and running straight are both bad ideas.
    const lead = def.mortarWindup * 0.6;
    const p = new Vector3(position.x + velocity.x * lead, position.y, position.z + velocity.z * lead);
    const floor = this.physics.raycast(p.add(new Vector3(0, 0.5, 0)), p.add(new Vector3(0, -12, 0)), Layer.World);
    const ground = floor?.point ?? new Vector3(p.x, 0, p.z);
    ctx.telegraphs.add(ground, def.mortarRadius, def.mortarWindup, () => {
      if (this.disposed) return;
      ctx.blasts.add({ point: ground, radius: def.mortarRadius, damage: 60, color: 'fire', hurtsPlayer: def.mortarDamage, ignore: this });
    });
  }

  private leap(): void {
    this.mode = 'leap';
    this.timer = LEAP_TIME;
    this.stuck = 0;
  }

  private comeDown(ctx: EnemyContext): void {
    const p = ctx.player.position;
    const cells = ctx.flow.freeCells().filter((c) => {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      return d > 7 && d < 14 && c.y < 1 && Math.abs(c.x) < 16;
    });
    const cell = cells[Math.floor(Math.random() * cells.length)];
    this.landing.copyFrom(cell ?? new Vector3(p.x, 0, p.z));
    this.mode = 'landing';
    this.marked = false;
    this.timer = LAND_TIME;
  }

  private land(ctx: EnemyContext): void {
    if (this.disposed) return;
    this.mode = 'walk';
    this.pound(ctx, this.landing, LAND_RADIUS, this.def.stompDamage);
  }

  private pound(ctx: EnemyContext, point: Vector3, radius: number, damage: number): void {
    ctx.thud(point, 1);
    ctx.blasts.add({ point, radius, damage: 80, color: 'dust', hurtsPlayer: damage, ignore: this });
  }

  private foot(): Vector3 {
    return new Vector3(this.at.x, this.at.y - this.def.height / 2, this.at.z);
  }
}

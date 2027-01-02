import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsShapeCapsule } from '@babylonjs/core/Physics/v2/physicsShape';
import type { Scene } from '@babylonjs/core/scene';
import type { Pose } from '../anim/Rig';
import { gait } from '../anim/gait';
import type { Beams } from '../combat/Beams';
import type { Blasts } from '../combat/Blasts';
import type { Fields } from '../combat/Fields';
import type { Telegraphs } from '../combat/Telegraphs';
import type { EnemyDef } from '../data';
import { clamp, wrapAngle } from '../core/math';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { FlowField } from '../world/FlowField';
import type { BodyView } from './BodyView';
import { CharacterView } from './CharacterView';
import { Entity } from './Entity';
import type { ViewFactory } from './EntityView';
import type { Player } from './Player';
import type { Projectiles } from './Projectiles';
import { Ragdoll } from './Ragdoll';
import type { Shield } from './Shield';

/** What an enemy needs to know about the rest of the game. */
export interface EnemyContext {
  player: Player;
  flow: FlowField;
  projectiles: Projectiles;
  blasts: Blasts;
  telegraphs: Telegraphs;
  beams: Beams;
  fields: Fields;
  /** Limits how many enemies fire at once, so a crowd is survivable. */
  requestShot(): boolean;
  /** Whether whoever is at this spot cannot be made out. */
  hides: (p: Vector3) => boolean;
  /** Give `enemy` something to hide behind. */
  arm(enemy: Enemy, type: string): Shield;
  /** Ask for reinforcements; false if there are plenty already. */
  call(count: number, below: number): boolean;
  thud(point: Vector3, strength: number): void;
  /** A shot that is over at once, and so is no projectile. */
  crack(point: Vector3): void;
  spawn(type: string, floor: Vector3): Enemy;
  /** Whether a blast or bullet of this strength breaks or kills it is up to the game. */
  hit(entity: Entity, damage: number): void;
}

/** `drop` is the fall from the rooftops that reinforcements arrive by. */
export type EnemyState = 'drop' | 'stand' | 'tumble' | 'rise' | 'dead';

const ALERT = new Color3(1, 0.95, 0.4);
const DEAD = new Color3(0.2, 0.2, 0.22);
const NO_TINT = new Color3(1, 1, 1);
const SIGHT_INTERVAL = 0.2;
/** Someone at a post looks up when the player is this close. */
const NOTICE = 34;
const DROP_SPEED = 9;
const DROP_LIMIT = 4;
const STAND_UP_SPEED = 2.1;
const STUCK_TIME = 0.5;
const HOP_SPEED = 5;
/** Seconds for a body to go from posed to limp. */
const LIMP_TIME = 0.12;

export interface EnemyParts {
  physics: PhysicsWorld;
  views: ViewFactory;
  type: string;
  def: EnemyDef;
  /** Where its feet go. */
  floor: Vector3;
}

/** Balance, falling over and getting up again: what every enemy shares. Subclasses decide how to fight. */
export abstract class Enemy extends Entity {
  readonly def: EnemyDef;
  state: EnemyState = 'stand';
  shield: Shield | null = null;
  /** Stays at its post until it sees the player close by, or is hurt. */
  waits = false;

  protected readonly look: CharacterView | null;
  protected windup = 0;
  protected seesPlayer = false;
  protected readonly wish = new Vector3();
  protected readonly v = new Vector3();
  protected faceYaw = 0;
  private readonly scene: Scene;
  private timer = 0;
  private stun = 0;
  private dazzled = 0;
  private sightTimer = Math.random() * SIGHT_INTERVAL;
  private ragdoll: Ragdoll | null = null;
  private stuck = 0;
  private lastX = 0;
  private lastZ = 0;
  private animTime = 0;
  private limp = 0;
  private limpFrom: Pose | null = null;
  private limpPose: Pose | null = null;

  constructor({ physics, views, type, def, floor }: EnemyParts) {
    const { radius, height } = def;
    const at = floor.add(new Vector3(0, height / 2 + 0.02, 0));
    const isPerson = def.model !== 'drone';
    const view: BodyView = isPerson
      ? views.character(views.cast.pick(def.model), def.scale, height / 2, at)
      : views.prop(type, { model: def.model, scale: def.scale }, at);
    super(physics, {
      kind: 'enemy',
      type,
      view,
      shape: standingShape(def, views.scene),
      weight: def.weight,
      health: def.health,
      half: new Vector3(radius, height / 2, radius),
      boxCenter: Vector3.Zero(),
      layer: Layer.Enemy,
      angularDamping: 2,
    });
    this.scene = views.scene;
    this.def = def;
    this.look = view instanceof CharacterView ? view : null;
    this.look?.animator.play('idle', { fade: 0 });
    this.look?.animator.overlay(null);
    this.setRotationLocked(true);
  }

  override get clings(): boolean {
    return (this.def.clings ?? false) && this.alive && this.state === 'stand';
  }

  /** Dead bodies finish tumbling, then the game removes them. */
  get expired(): boolean {
    return this.state === 'dead' && this.timer <= 0;
  }

  /** On its feet and able to hurt the player. */
  get active(): boolean {
    return this.state === 'stand' && !this.held;
  }

  protected abstract fight(dt: number, ctx: EnemyContext): void;

  /** Attacks and guards end here, whenever balance is lost. */
  protected onDown(): void {
    this.windup = 0;
    this.shield?.detach();
  }

  onShieldHit(impulse: number, from: Vector3): void {
    if (this.state !== 'stand') return;
    const away = this.position.subtract(from);
    away.y = 0;
    this.setOwnVelocity(this.ownVelocity().add(away.normalize().scaleInPlace(Math.min(7, impulse / this.mass))));
    this.look?.animator.overlay('blockHit', { restart: true });
  }

  onShieldLost(): void {
    this.shield = null;
  }

  override onGrabbed(): void {
    super.onGrabbed();
    this.tumble();
    const a = Math.random() * Math.PI * 2;
    this.body.setAngularVelocity(new Vector3(Math.cos(a) * 4, 1, Math.sin(a) * 4));
  }

  override onReleased(): void {
    super.onReleased();
    if (this.state !== 'dead') this.tumble();
  }

  override launch(velocity: Vector3, curve: Vector3, curveTime: number): void {
    super.launch(velocity, curve, curveTime);
    this.ragdoll?.setVelocity(velocity.scale(this.pace));
  }

  /** Fall in from above. */
  drop(): void {
    this.state = 'drop';
    this.timer = DROP_LIMIT;
  }

  /** Let go of balance and become a limp physics body. */
  tumble(): void {
    if (this.state === 'dead') return;
    if (this.state !== 'tumble') this.goLimp();
    this.state = 'tumble';
    this.timer = this.def.recoverDelay;
  }

  /** Out of step for a moment: whatever it was about to do, it does not. */
  flinch(seconds: number): void {
    if (this.state !== 'stand') return;
    this.stun = Math.max(this.stun, seconds);
    this.windup = 0;
    this.waits = false;
  }

  get stunned(): boolean {
    return this.stun > 0 && this.state === 'stand';
  }

  /** Cannot see for a while. */
  blind(seconds: number): void {
    this.dazzled = Math.max(this.dazzled, seconds);
  }

  override setPace(pace: number): void {
    if (pace === this.pace) return;
    this.ragdoll?.setPace(pace, pace / this.pace);
    super.setPace(pace);
  }

  /** Pull hands towards a point: something is being held on to. */
  reach(point: Vector3): void {
    this.ragdoll?.reach(point);
  }

  die(): void {
    if (this.state === 'dead') return;
    if (this.state !== 'tumble') this.goLimp();
    this.state = 'dead';
    this.timer = this.def.corpseTime;
    // Without a weight it can no longer be grabbed. The body keeps the mass it already has.
    this.weight = undefined;
    this.body.setGravityFactor(this.pace * this.pace);
    // Corpses do not get underfoot, but one in flight still hits what it was thrown at.
    this.layer = Layer.Limb;
    if (!this.thrown) this.setLayer(this.layer);
  }

  think(dt: number, ctx: EnemyContext): void {
    if (this.state === 'dead') {
      this.timer -= dt;
      return;
    }
    if (this.held) return;
    switch (this.state) {
      case 'drop':
        this.fall(dt, ctx);
        break;
      case 'tumble':
        this.waitToSettle(dt);
        break;
      case 'rise':
        this.timer -= dt;
        this.steer(dt, this.yaw());
        if (this.timer <= 0) this.state = 'stand';
        break;
      default:
        this.watch(dt, ctx);
        if (this.stun > 0) {
          this.stun -= dt;
          this.wish.setAll(0);
          this.steer(dt, this.yaw());
          this.look?.animator.overlay(null);
          this.look?.animator.play('hit', { speed: 0.8 });
          break;
        }
        if (this.waits && this.onPost(ctx.player)) this.steer(dt, this.yaw());
        else this.fight(dt, ctx);
        this.animate();
    }
  }

  private onPost(player: Player): boolean {
    const near = Vector3.DistanceSquared(this.position, player.position) < NOTICE * NOTICE;
    this.waits = this.look !== null && this.health >= this.maxHealth && !(near && this.seesPlayer);
    return this.waits;
  }

  override update(dt: number): void {
    super.update(dt);
    this.animTime += dt;
  }

  override updateView(dt: number): void {
    super.updateView(dt);
    const { look, ragdoll } = this;
    const t = this.animTime;
    this.animTime = 0;
    if (!look || t === 0) return;
    const { pose } = look.animator;
    if (ragdoll && this.limpFrom && this.limpPose) {
      this.limp = Math.min(1, this.limp + t / LIMP_TIME);
      ragdoll.writePose(this.limpPose);
      pose.rotation.set(this.limpFrom.rotation);
      pose.hips.set(this.limpFrom.hips);
      look.rig.blend(pose, this.limpPose, this.limp);
    } else {
      look.animator.update(t);
    }
    look.applyPose(pose);
  }

  override dispose(): void {
    if (this.disposed) return;
    this.shield?.detach();
    this.dropRagdoll();
    super.dispose();
  }

  protected override tint(): Color3 {
    if (this.state === 'dead') return DEAD;
    return this.windup > 0 ? ALERT : NO_TINT;
  }

  protected override tintAmount(): number {
    if (this.state === 'dead') return 0.2;
    return Math.max(super.tintAmount(), this.windup > 0 ? 0.35 : 0);
  }

  /** Legs that match the ground speed. Subclasses add arms. */
  protected animate(): void {
    if (this.look) gait(this.look.animator, this.v.x, this.v.z, this.yaw(), this.def.scale);
  }

  /** Accelerate towards `wish` and turn to face `yaw`, no faster than this kind of enemy can. */
  protected steer(dt: number, yaw: number, speed = this.def.moveSpeed): void {
    const def = this.def;
    const v = this.ownVelocity(this.v);
    // In the air there is nothing to push against.
    const grip = Math.abs(v.y) > 3 ? 0.1 : 1;
    const step = def.acceleration * grip * dt;
    const ax = this.wish.x * speed - v.x;
    const az = this.wish.z * speed - v.z;
    const gap = Math.hypot(ax, az);
    const k = gap > step ? step / gap : 1;
    v.x += ax * k;
    v.z += az * k;
    this.setOwnVelocity(v);
    this.turn(yaw);
  }

  protected turn(yaw: number): void {
    const rate = this.def.turnSpeed;
    this.body.setAngularVelocity(new Vector3(0, clamp(wrapAngle(yaw - this.yaw()) * 10, -rate, rate) * this.pace, 0));
  }

  /** Walk the shortest route to the player, looking where it goes until the player is in sight. */
  protected approach(dt: number, ctx: EnemyContext, speed?: number): void {
    this.wish.setAll(0);
    ctx.flow.direction(this.position, this.wish);
    const moving = this.wish.lengthSquared() > 0.01;
    this.steer(dt, this.seesPlayer || !moving ? this.faceYaw : Math.atan2(this.wish.x, this.wish.z), speed);
    this.hopIfStuck(dt, moving);
  }

  /** Kerbs, ramp edges and fallen crates are too high to walk over: jump. */
  private hopIfStuck(dt: number, moving: boolean): void {
    const p = this.position;
    const crawl = Math.hypot(p.x - this.lastX, p.z - this.lastZ) < 0.6 * dt;
    this.lastX = p.x;
    this.lastZ = p.z;
    this.stuck = moving && crawl ? this.stuck + dt : 0;
    if (this.stuck < STUCK_TIME) return;
    this.stuck = 0;
    this.v.y = HOP_SPEED;
    this.setOwnVelocity(this.v);
  }

  protected rangeTo(player: Player): number {
    return Math.hypot(player.seen.x - this.position.x, player.seen.z - this.position.z);
  }

  protected eye(): Vector3 {
    return this.position.add(new Vector3(0, this.def.height * 0.25, 0));
  }

  protected yaw(): number {
    const q = this.view.mesh.rotationQuaternion ?? Quaternion.Identity();
    return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  }

  /** How far the player is off to the side of where this enemy faces, in radians. */
  protected bearing(): number {
    return Math.abs(wrapAngle(this.faceYaw - this.yaw()));
  }

  protected fire(ctx: EnemyContext): void {
    const { shotSpread = 0, shotSpeed = 18, shotDamage = 5, radius } = this.def;
    const from = this.eye();
    const aim = ctx.player.seen.subtract(from);
    const spread = () => (Math.random() - 0.5) * 2 * shotSpread * aim.length();
    aim.addInPlaceFromFloats(spread(), spread(), spread()).normalize();
    from.addInPlace(aim.scale(radius + 0.15));
    ctx.projectiles.fire(from, aim.scaleInPlace(shotSpeed), shotDamage, this);
  }

  protected onStand(): void {}

  private watch(dt: number, { player, hides }: EnemyContext): void {
    const target = player.seen;
    this.dazzled = Math.max(0, this.dazzled - dt);
    this.faceYaw = Math.atan2(target.x - this.position.x, target.z - this.position.z);
    this.sightTimer -= dt;
    if (this.sightTimer <= 0) {
      this.sightTimer = SIGHT_INTERVAL;
      this.seesPlayer = this.dazzled <= 0 && !hides(target) && !this.physics.raycast(this.eye(), target, Layer.World);
    }
  }

  private fall(dt: number, ctx: EnemyContext): void {
    this.timer -= dt;
    const v = this.ownVelocity(this.v);
    this.look?.animator.play('air');
    const feet = this.position.add(new Vector3(0, -this.def.height / 2 - 0.15, 0));
    const landed = v.y > -1 && this.timer < DROP_LIMIT - 0.3;
    if (landed || this.timer <= 0) {
      this.state = 'stand';
      this.onStand();
      if (this.def.weight > 150) ctx.thud(feet, 0.3);
      return;
    }
    v.set(v.x * 0.9, Math.max(v.y, -DROP_SPEED), v.z * 0.9);
    this.setOwnVelocity(v);
  }

  private goLimp(): void {
    this.onDown();
    const { look } = this;
    this.setRotationLocked(false);
    if (!look) return;
    this.replaceShape(torsoShape(this.def, look.rig.pack.body.torso, this.scene));
    this.setRotationLocked(false);
    this.ragdoll = new Ragdoll(this.scene, this.physics, look.rig, this, this.def.scale, this.def.height / 2);
    this.ragdoll.setPace(this.pace, 1);
    look.animator.overlay(null);
    this.limp = 0;
    this.limpFrom ??= look.rig.createPose();
    this.limpPose ??= look.rig.createPose();
    this.limpFrom.rotation.set(look.animator.pose.rotation);
    this.limpFrom.hips.set(look.animator.pose.hips);
  }

  private dropRagdoll(): void {
    this.ragdoll?.dispose();
    this.ragdoll = null;
  }

  private waitToSettle(dt: number): void {
    const settled = this.ownVelocity(this.v).lengthSquared() < 1;
    this.timer = settled ? this.timer - dt : this.def.recoverDelay;
    if (this.timer <= 0) this.getUp();
  }

  /** Swap the limp body for an upright one in the same place, and let the animation bridge the gap. */
  private getUp(): void {
    const { look, def } = this;
    const node = this.view.mesh;
    const from = { position: node.position.clone(), rotation: (node.rotationQuaternion ?? Quaternion.Identity()).clone() };
    // The torso is not at the node's origin; the spot to stand on is under the torso itself.
    const [low, high] = look?.rig.pack.body.torso ?? [0, 0];
    const p = look
      ? new Vector3(0, ((low + high) / 2) * def.scale - def.height / 2, 0).applyRotationQuaternionInPlace(from.rotation).addInPlace(from.position)
      : from.position.clone();
    const mask = Layer.World | Layer.Prop;
    const floor = this.physics.raycast(p.add(new Vector3(0, 0.4, 0)), p.add(new Vector3(0, -3, 0)), mask, this.body);
    p.y = (floor ? floor.point.y : p.y - def.height * 0.2) + def.height / 2 + 0.02;
    const to = { position: p, rotation: Quaternion.RotationYawPitchRoll(this.yaw(), 0, 0) };

    this.dropRagdoll();
    if (look) {
      this.replaceShape(standingShape(def, this.scene));
      look.rig.rebase(look.animator.pose, from, to, def.scale, def.height / 2);
      look.animator.play('standUp', { loop: false, restart: true, fade: 0.25, speed: STAND_UP_SPEED });
    }
    this.teleport(to.position, to.rotation);
    this.setRotationLocked(true);
    this.body.setLinearVelocity(Vector3.Zero());
    this.body.setAngularVelocity(Vector3.Zero());
    this.wish.setAll(0);
    this.state = 'rise';
    this.timer = look ? look.rig.pack.clip('standUp').duration / STAND_UP_SPEED : 0.2;
    this.onStand();
  }
}

function standingShape(def: EnemyDef, scene: Scene): PhysicsShapeCapsule {
  const end = Math.max(0.01, def.height / 2 - def.radius);
  return capsule(-end, end, def.radius, def, scene);
}

/** Hips to shoulders, measured from the middle of the standing body. */
function torsoShape(def: EnemyDef, [low, high, radius]: number[], scene: Scene): PhysicsShapeCapsule {
  const s = def.scale;
  const feet = def.height / 2;
  return capsule((low + radius) * s - feet, (high - radius) * s - feet, radius * s, def, scene);
}

function capsule(from: number, to: number, radius: number, def: EnemyDef, scene: Scene): PhysicsShapeCapsule {
  const shape = new PhysicsShapeCapsule(new Vector3(0, from, 0), new Vector3(0, to, 0), radius, scene);
  shape.material = { friction: def.friction, restitution: def.restitution };
  return shape;
}

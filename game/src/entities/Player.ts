import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CharacterSupportedState, PhysicsCharacterController } from '@babylonjs/core/Physics/v2/characterController';
import type { PlayerDef } from '../data';
import type { InputManager } from '../input/InputManager';
import { COLLIDES, Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { ViewFactory } from './EntityView';
import { PlayerLook } from './PlayerLook';

const DOWN = new Vector3(0, -1, 0);
/** Running over the top of a ramp keeps contact if the floor is within this drop. */
const SNAP_DROP = 0.45;
/** After being knocked back, steering is weak for this long. */
const STAGGER_TIME = 0.3;

const FALL_DEPTH = -7;
const SAFE_MARGIN = 2.2;
const FALL_DAMAGE = 20;

/** Up with the jump button, or where the view points when moving. */
function wishFlight(input: InputManager, pitch: number): number {
  const up = input.isHeld('jump') ? 1 : 0;
  return Math.max(-1, Math.min(1, up + input.move.y * Math.sin(pitch)));
}

/** Kinematic capsule: precise control, but it still shoves dynamic bodies. */
export class Player {
  readonly look: PlayerLook;
  readonly velocity = Vector3.Zero();
  health: number;
  grounded = false;
  yaw = 0;
  /** Set by whichever ability has its hands full. */
  carrying = false;
  /** Set by the hover ability: 1 while climbing, 0 while holding height, null when not hovering. */
  hover: number | null = null;
  /** Free flight, wherever the view points. */
  flying = false;
  /** A dodge in the air also lifts. */
  airLift = false;
  /** Asked when a hit would be the last. True means it was not. */
  onFatal: (() => boolean) | undefined;
  onHurt: ((amount: number) => void) | undefined;
  onMove: ((what: 'dodge' | 'jump' | 'land', speed: number) => void) | undefined;
  /** Multiplies run speed. */
  boost = 1;
  /** How fast the world goes compared with the player; 0 while it stands still. */
  world = 1;
  /** A jump began in the latest step. */
  jumped = false;
  /** Where the player would like to go, as of the latest step. */
  readonly wish = Vector3.Zero();
  /** Fastest fall allowed. */
  maxFall = Infinity;

  private readonly controller: PhysicsCharacterController;
  private readonly gravity: Vector3;
  private start: Vector3;
  private readonly dodgeDirection = Vector3.Zero();
  private coyote = 0;
  private jumpBuffer = 0;
  private canSnap = false;
  private dodgeTimer = 0;
  private dodgeCooldown = 0;
  /** Dodges left before a pause for breath. */
  private dodges = 1;
  private breath = 0;
  private upgrades = { health: 0, dodges: 1, mend: 0 };
  private stagger = 0;
  private unhurt = 0;
  private readonly safe = Vector3.Zero();
  private readonly shove = Vector3.Zero();
  private dashTimer = 0;
  private readonly dashVelocity = Vector3.Zero();
  private decoyTimer = 0;
  private readonly decoy = Vector3.Zero();

  constructor(
    views: ViewFactory,
    private readonly physics: PhysicsWorld,
    private readonly def: PlayerDef,
    start: Vector3,
  ) {
    this.start = start.clone();
    this.health = def.health;
    this.gravity = new Vector3(0, -def.gravity, 0);
    this.controller = new PhysicsCharacterController(
      start,
      { capsuleHeight: def.height, capsuleRadius: def.radius },
      views.scene,
    );
    this.controller.shape.filterMembershipMask = Layer.Player;
    this.controller.shape.filterCollideMask = COLLIDES[Layer.Player];
    this.controller.characterMass = def.mass;
    this.controller.characterStrength = def.pushStrength;
    this.controller.maxCharacterSpeedForSolver = 60;
    this.controller.maxSlopeCosine = Math.cos((50 * Math.PI) / 180);

    this.look = new PlayerLook(views.character('hero', 1, def.height / 2, start));
    this.syncView();
  }

  /** Capsule centre. */
  get position(): Vector3 {
    return this.controller.getPosition();
  }

  get alive(): boolean {
    return this.health > 0;
  }

  get maxHealth(): number {
    return this.def.health + this.upgrades.health;
  }

  get maxDodges(): number {
    return this.upgrades.dodges;
  }

  /** What the lab has made of this body. Takes effect at the next reset. */
  upgrade(health: number, dodges: number, mend: number): void {
    this.upgrades = { health, dodges, mend };
  }

  get radius(): number {
    return this.def.radius;
  }

  get halfHeight(): number {
    return this.def.height / 2;
  }

  get dodging(): boolean {
    return this.dodgeTimer > 0 || this.dashTimer > 0;
  }

  get dashing(): boolean {
    return this.dashTimer > 0;
  }

  /** Where the others believe the player to be. */
  get seen(): Vector3 {
    return this.decoyTimer > 0 ? this.decoy : this.position;
  }

  /** Straight that way, up and down included, and nothing hits on the way. */
  dash(direction: Vector3, speed: number, seconds: number): void {
    this.dashVelocity.copyFrom(direction).scaleInPlace(speed);
    this.dashTimer = seconds;
    this.dodgeTimer = 0;
    this.canSnap = false;
  }

  stopDash(): void {
    if (this.dashTimer > 0) this.dashTimer = 1e-6;
  }

  /** They go on looking at where the player is now. */
  leaveBehind(seconds: number): void {
    this.decoy.copyFrom(this.position);
    this.decoyTimer = seconds;
  }

  /** As it was a while ago. */
  restore(position: Vector3, health: number): void {
    this.teleport(position);
    this.health = Math.min(this.maxHealth, Math.max(1, health));
  }

  /** Take a hit, and with it a push. Dodging avoids both. */
  hurt(amount: number, push?: Vector3): void {
    if (this.dodging || !this.alive) return;
    this.lose(amount);
    if (push) {
      this.shove.addInPlace(push);
      this.stagger = STAGGER_TIME;
    }
    this.unhurt = 0;
  }

  private lose(amount: number): void {
    this.health = Math.max(0, this.health - amount);
    if (amount > 0) this.onHurt?.(amount);
    if (this.health === 0 && this.onFatal?.()) this.health = 1;
  }

  /** Push aside without hurting. */
  nudge(velocity: Vector3): void {
    this.shove.addInPlace(velocity);
  }

  heal(amount: number): void {
    if (this.alive) this.health = Math.min(this.maxHealth, this.health + amount);
  }

  reset(start = this.start): void {
    this.start = start.clone();
    this.safe.copyFrom(start);
    this.unhurt = 0;
    this.carrying = false;
    this.boost = 1;
    this.maxFall = Infinity;
    this.world = 1;
    this.dashTimer = this.decoyTimer = 0;
    this.jumped = false;
    this.hover = null;
    this.flying = false;
    this.airLift = false;
    this.stagger = 0;
    this.shove.setAll(0);
    this.dodges = this.maxDodges;
    this.health = this.maxHealth;
    this.velocity.setAll(0);
    this.controller.setVelocity(this.velocity);
    this.controller.setPosition(this.start);
    this.coyote = this.jumpBuffer = this.dodgeTimer = this.dodgeCooldown = 0;
    this.syncView();
  }

  teleport(position: Vector3): void {
    this.controller.setPosition(position);
    this.velocity.setAll(0);
    this.controller.setVelocity(this.velocity);
    this.syncView();
  }

  update(dt: number, input: InputManager, yaw: number, pitch = 0): void {
    const def = this.def;
    this.yaw = yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const wishX = input.move.x * cos + input.move.y * sin;
    const wishZ = -input.move.x * sin + input.move.y * cos;

    this.wish.set(wishX, 0, wishZ);
    this.jumped = false;
    this.decoyTimer = Math.max(0, this.decoyTimer - dt * this.world);
    // What stands still cannot be pushed either.
    this.controller.characterStrength = this.world > 0 ? def.pushStrength : 0;

    const support = this.controller.checkSupport(dt, DOWN);
    const rising = this.velocity.y > 0.5 && this.coyote <= 0;
    const wasFalling = this.grounded ? 0 : -this.velocity.y;
    this.grounded = support.supportedState === CharacterSupportedState.SUPPORTED && !rising;

    if (this.grounded && wasFalling > 2) this.onMove?.('land', wasFalling);
    this.coyote = this.grounded ? def.coyoteTime : this.coyote - dt;
    this.jumpBuffer = input.pressed('jump') ? def.jumpBuffer : this.jumpBuffer - dt;
    this.dodgeCooldown -= dt;
    if (this.dodges < this.maxDodges) {
      this.breath -= dt;
      if (this.breath <= 0) {
        this.dodges++;
        this.breath = def.dodgeCooldown;
      }
    }

    const v = this.velocity.copyFrom(this.controller.getVelocity());
    const ground = support.averageSurfaceVelocity.scale(this.world);
    if (this.grounded) v.subtractInPlace(ground);

    let lift = false;
    if (input.pressed('dodge') && this.dodgeCooldown <= 0 && this.dodges > 0) {
      this.dodgeTimer = def.dodgeTime;
      this.dodgeCooldown = def.dodgeGap;
      this.dodges--;
      this.breath = def.dodgeCooldown;
      this.onMove?.('dodge', def.dodgeSpeed);
      lift = this.airLift && !this.grounded;
      const length = Math.hypot(wishX, wishZ);
      // With no direction held, hop back out of trouble.
      if (length > 0.1) this.dodgeDirection.set(wishX / length, 0, wishZ / length);
      else this.dodgeDirection.set(-sin, 0, -cos);
    }

    const runSpeed = def.runSpeed * this.boost;
    this.stagger -= dt;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      // At the end of it, no faster than on foot.
      const over = this.dashTimer <= 0;
      v.copyFrom(this.dashVelocity);
      if (over) v.scaleInPlace(Math.min(1, runSpeed / Math.max(0.01, v.length())));
    } else if (this.dodgeTimer > 0) {
      this.dodgeTimer -= dt;
      const speed = this.dodgeTimer > 0 ? def.dodgeSpeed : runSpeed;
      v.x = this.dodgeDirection.x * speed;
      v.z = this.dodgeDirection.z * speed;
    } else {
      const dx = wishX * runSpeed - v.x;
      const dz = wishZ * runSpeed - v.z;
      const gap = Math.hypot(dx, dz);
      const grip = this.stagger > 0 ? 0.25 : 1;
      const step = (this.grounded ? def.groundAcceleration : def.airAcceleration) * grip * dt;
      const k = gap > step ? step / gap : 1;
      v.x += dx * k;
      v.z += dz * k;
    }

    if (this.dashTimer > 0) {
      this.grounded = false;
      this.canSnap = false;
    } else if (this.flying) {
      const climb = wishFlight(input, pitch) * def.flySpeed;
      if (this.dodgeTimer <= 0) {
        const flat = def.flySpeed * (input.move.y > 0 ? Math.cos(pitch) : 1);
        const k = 1 - Math.exp(-6 * dt);
        v.x += (wishX * flat - v.x) * k;
        v.z += (wishZ * flat - v.z) * k;
      }
      v.y += (climb - v.y) * (1 - Math.exp(-7 * dt));
      this.grounded = false;
      this.canSnap = false;
      this.jumpBuffer = 0;
    } else if (this.hover !== null && !this.grounded) {
      const want = this.hover * def.hoverRise;
      v.y += (want - v.y) * (1 - Math.exp(-9 * dt));
      this.canSnap = false;
    } else if (this.grounded) {
      // Follow the slope, so running downhill does not turn into a series of hops.
      const n = support.averageSurfaceNormal;
      v.y = n.y > 0.1 ? -(v.x * n.x + v.z * n.z) / n.y : 0;
      v.addInPlace(ground);
      this.canSnap = true;
    } else {
      v.y = Math.max(v.y - def.gravity * dt, -this.maxFall);
      const drop = this.canSnap ? this.dropToFloor() : null;
      if (drop === null) this.canSnap = false;
      else {
        this.grounded = true;
        this.coyote = def.coyoteTime;
        v.y = -Math.min(drop / dt, def.runSpeed);
      }
    }

    if (this.jumpBuffer > 0 && this.coyote > 0) {
      v.y = def.jumpSpeed;
      this.onMove?.('jump', def.jumpSpeed);
      this.jumped = true;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.grounded = false;
      this.canSnap = false;
    }

    if (lift) {
      v.y = def.jumpSpeed;
      this.canSnap = false;
    }

    if (this.shove.lengthSquared() > 0) {
      v.addInPlace(this.shove);
      if (this.shove.y > 2) {
        this.grounded = false;
        this.canSnap = false;
      }
      this.shove.setAll(0);
    }

    this.controller.setVelocity(v);
    this.controller.integrate(dt, support, this.gravity);
    this.velocity.copyFrom(this.controller.getVelocity());
    // Squeezed out of the world: back to the last solid ground.
    if (this.position.y < FALL_DEPTH) this.climbBack();
    else if (this.grounded && this.position.y > 0 && this.surrounded()) this.safe.copyFrom(this.position);
    this.recover(dt);
    this.syncView();
    this.look.advance(dt);
  }

  setAlpha(alpha: number): void {
    this.look.view.setAlpha(alpha);
  }

  /** Once per rendered frame. */
  updateView(): void {
    const { velocity, yaw, grounded, carrying } = this;
    const dodge = this.dodgeTimer > 0 ? Math.atan2(this.dodgeDirection.x, this.dodgeDirection.z) : null;
    this.look.update({ vx: velocity.x, vz: velocity.z, yaw, grounded, dodge, carrying, down: !this.alive });
  }

  /** Solid ground on every side: a place to come back to without falling straight off again. */
  private surrounded(): boolean {
    return [0, 1, 2, 3].every((i) => {
      const from = this.position.add(new Vector3([1, -1, 0, 0][i], 0, [0, 0, 1, -1][i]).scaleInPlace(SAFE_MARGIN));
      return this.physics.raycast(from, from.add(new Vector3(0, -this.halfHeight - 1, 0)), Layer.World) !== null;
    });
  }

  /** Over the edge: it costs health, but the way back is short. */
  private climbBack(): void {
    this.lose(FALL_DAMAGE);
    this.unhurt = 0;
    this.teleport(this.safe);
  }

  /** Out of trouble for a while: get back up to half, never beyond. */
  private recover(dt: number): void {
    this.unhurt += dt;
    const { regenDelay, regenRate, regenTo } = this.def;
    const cap = this.maxHealth * (regenTo + this.upgrades.mend);
    if (this.alive && this.unhurt > regenDelay && this.health < cap) {
      this.health = Math.min(cap, this.health + regenRate * dt);
    }
  }

  /** Gap under the feet if there is walkable floor just below, else null. */
  private dropToFloor(): number | null {
    const from = this.position;
    const foot = this.halfHeight;
    const to = from.add(new Vector3(0, -(foot + SNAP_DROP), 0));
    const hit = this.physics.raycast(from, to, Layer.World);
    return hit && hit.normal.y > this.controller.maxSlopeCosine ? Math.max(0, hit.distance - foot) : null;
  }

  /** Put what is seen where the body is. */
  syncView(): void {
    const { mesh } = this.look.view;
    mesh.position.copyFrom(this.position);
    if (mesh.rotationQuaternion) Quaternion.RotationYawPitchRollToRef(this.yaw, 0, 0, mesh.rotationQuaternion);
  }
}

import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import type { PhysicsShape } from '@babylonjs/core/Physics/v2/physicsShape';
import type { OrientedBox } from '../core/math';
import { COLLIDES, Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { BodyView } from './BodyView';

export type EntityKind = 'enemy' | 'prop';

export interface EntityOptions {
  kind: EntityKind;
  type: string;
  view: BodyView;
  shape: PhysicsShape;
  /** Parts of a compound `shape`. Havok filters on these, not on the container. */
  childShapes?: readonly PhysicsShape[];
  /** Resistance to spinning; round bodies need more to come to rest. */
  angularDamping?: number;
  /** Presence of a weight is what makes a body dynamic and grabbable. */
  weight: number | undefined;
  health: number;
  half: Vector3;
  /** Centre of the bounding box in body space. */
  boxCenter: Vector3;
  layer: number;
  /** Overrides the default of dynamic with a weight, static without. */
  motion?: PhysicsMotionType;
}

const WHITE = new Color3(1, 1, 1);
/** After a throw, how long the body ignores the player it was launched past. */
const THROW_GRACE = 0.35;
/** A thrown body counts as a projectile until it slows down or this runs out. */
const THROWN_TIME = 4;

const spin = new Vector3();

/** Everything a body does, this much faster. */
export function rescale(body: PhysicsBody, k: number): void {
  body.getLinearVelocityToRef(spin);
  body.setLinearVelocity(spin.scaleInPlace(k));
  body.getAngularVelocityToRef(spin);
  body.setAngularVelocity(spin.scaleInPlace(k));
}

export class Entity {
  readonly kind: EntityKind;
  readonly type: string;
  readonly view: BodyView;
  readonly body: PhysicsBody;
  shape: PhysicsShape;
  readonly maxHealth: number;
  /** Infinity for fixed props. Survives death, unlike `weight`. */
  readonly mass: number;
  weight: number | undefined;
  health: number;
  held = false;
  disposed = false;
  /** Multiplies the damage this body deals when it hits something. Reset by the next grab. */
  power = 1;
  /** Things that may happen once per throw and already have. */
  readonly spent = new Set<string>();
  /** How fast time runs for it, where it does not run everywhere alike. */
  pace = 1;
  /** Velocity before the latest physics step; contacts are resolved by the time we hear of them. */
  readonly lastVelocity = Vector3.Zero();

  protected layer: number;
  private readonly childShapes: readonly PhysicsShape[];
  private readonly angularDamping: number;
  private readonly boxCenter: Vector3;
  private readonly box: OrientedBox;
  private thrownTimer = 0;
  private graceTimer = 0;
  private flashAmount = 0;
  private curveTimer = 0;
  private readonly curve = Vector3.Zero();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();

  constructor(
    protected readonly physics: PhysicsWorld,
    options: EntityOptions,
  ) {
    this.kind = options.kind;
    this.type = options.type;
    this.view = options.view;
    this.shape = options.shape;
    this.weight = options.weight;
    this.mass = options.weight ?? Infinity;
    this.health = this.maxHealth = options.health;
    this.layer = options.layer;
    this.childShapes = options.childShapes ?? [];
    this.angularDamping = options.angularDamping ?? 0.3;
    this.boxCenter = options.boxCenter;
    const { mesh } = this.view;
    mesh.rotationQuaternion ??= Quaternion.Identity();
    this.box = { center: mesh.position.clone(), rotation: mesh.rotationQuaternion, half: options.half };

    const dynamic = this.weight !== undefined;
    // A body starts at its node's world position, which is stale for a node taken from a pool.
    mesh.computeWorldMatrix(true);
    this.body = new PhysicsBody(
      mesh,
      options.motion ?? (dynamic ? PhysicsMotionType.DYNAMIC : PhysicsMotionType.STATIC),
      false,
      mesh.getScene(),
    );
    this.body.shape = this.shape;
    physics.owners.set(this.body, this);
    this.setLayer(options.layer);
    if (dynamic) {
      this.setRotationLocked(false);
      this.body.setLinearDamping(0.02);
      this.body.setAngularDamping(this.angularDamping);
      const { COLLISION_STARTED } = physics.plugin._hknp.EventType;
      this.body.setEventMask(COLLISION_STARTED.value);
    }
  }

  get position(): Vector3 {
    return this.view.mesh.position;
  }

  /** Holds on to posts and colleagues when lifted. */
  get clings(): boolean {
    return false;
  }

  /** Whether anyone could lift it right now, given the strength. */
  get liftable(): boolean {
    return true;
  }

  get alive(): boolean {
    return !this.disposed && this.health > 0;
  }

  get grabbable(): boolean {
    return this.weight !== undefined && !this.disposed;
  }

  get thrown(): boolean {
    return this.thrownTimer > 0;
  }

  /** Mass as felt by whatever hits it. A shield is as hard to move as whoever carries it. */
  get impactMass(): number {
    return this.mass;
  }

  /** Middle of the body, which for a person is not where its node is. */
  get center(): Vector3 {
    return this.getBox().center;
  }

  /** World-space bounds, for aiming. */
  getBox(): OrientedBox {
    this.boxCenter.applyRotationQuaternionToRef(this.box.rotation, this.box.center);
    this.box.center.addInPlace(this.position);
    return this.box;
  }

  velocity(out = this.tmp): Vector3 {
    this.body.getLinearVelocityToRef(out);
    return out;
  }

  /** As it would be if time ran for it as it does elsewhere. */
  ownVelocity(out = this.tmp): Vector3 {
    return this.velocity(out).scaleInPlace(1 / this.pace);
  }

  setOwnVelocity(v: Vector3): void {
    this.body.setLinearVelocity(this.pace === 1 ? v : v.scaleToRef(this.pace, this.tmp2));
  }

  /** Time slows down or speeds up around it: the same path, at another speed. */
  setPace(pace: number): void {
    if (pace === this.pace) return;
    const k = pace / this.pace;
    this.pace = pace;
    if (!Number.isFinite(this.mass) || this.body.getMotionType() !== PhysicsMotionType.DYNAMIC) return;
    rescale(this.body, k);
    if (!this.held) this.body.setGravityFactor(pace * pace);
  }

  /** Returns true if this hit was fatal. */
  damage(amount: number): boolean {
    if (amount <= 0 || this.health <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.flashAmount = 1;
    return this.health === 0;
  }

  onGrabbed(): void {
    this.held = true;
    this.thrownTimer = 0;
    this.curveTimer = 0;
    this.power = 1;
    this.spent.clear();
    this.setLayer(Layer.Held);
    this.body.setGravityFactor(0);
    this.body.setAngularDamping(2.5);
  }

  /** Stop holding, keeping whatever velocity the body has. */
  onReleased(): void {
    this.held = false;
    this.graceTimer = THROW_GRACE;
    this.body.setGravityFactor(this.pace * this.pace);
    this.body.setAngularDamping(this.angularDamping);
  }

  launch(velocity: Vector3, curve: Vector3, curveTime: number): void {
    this.spent.clear();
    this.body.setLinearDamping(0);
    this.setOwnVelocity(velocity);
    this.thrownTimer = THROWN_TIME;
    this.curve.copyFrom(curve);
    this.curveTimer = curveTime;
  }

  /** Any solid contact ends the curve; from there it is an ordinary physics body. */
  onImpact(): void {
    this.curveTimer = 0;
  }

  /** Runs before each physics step. */
  update(dt: number): void {
    if (!Number.isFinite(this.mass)) return;
    if (this.curveTimer > 0) {
      const step = Math.min(dt, this.curveTimer);
      this.curveTimer -= dt;
      const v = this.ownVelocity();
      this.setOwnVelocity(v.addInPlaceFromFloats(this.curve.x * step, this.curve.y * step, this.curve.z * step));
    }
    if (this.graceTimer > 0 && !this.held) {
      this.graceTimer -= dt;
      if (this.graceTimer <= 0) this.setLayer(this.thrown ? Layer.Thrown : this.layer);
    }
    if (this.thrownTimer > 0) {
      this.thrownTimer -= dt;
      if (this.thrownTimer <= 0 || this.ownVelocity().lengthSquared() < 1) {
        this.thrownTimer = 0;
        this.body.setLinearDamping(0.02);
        if (this.graceTimer <= 0 && !this.held) this.setLayer(this.layer);
      }
    }
  }

  /** Visual-only state; also runs while the simulation is frozen. */
  updateView(dt: number): void {
    if (this.flashAmount > 0) this.flashAmount = Math.max(0, this.flashAmount - dt * 6);
    this.view.setTint(this.tint(), this.tintAmount());
  }

  protected tint(): Color3 {
    return WHITE;
  }

  protected tintAmount(): number {
    return this.flashAmount * 0.6;
  }

  /** Mass from the weight, inertia from the shape. Locked bodies stay upright. */
  setRotationLocked(locked: boolean): void {
    const computed = this.body.computeMassProperties();
    this.body.setMassProperties({
      mass: this.mass,
      centerOfMass: computed.centerOfMass,
      // Per unit of mass in Havok, so it needs no rescaling. Zero means it cannot be turned.
      inertia: locked ? Vector3.Zero() : computed.inertia,
      inertiaOrientation: computed.inertiaOrientation,
    });
  }

  teleport(position: Vector3, rotation: Quaternion): void {
    const mesh = this.view.mesh;
    mesh.position.copyFrom(position);
    mesh.rotationQuaternion?.copyFrom(rotation);
    this.body.disablePreStep = false;
    this.physics.plugin.setPhysicsBodyTransformation(this.body, mesh);
    this.body.disablePreStep = true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.owners.delete(this.body);
    this.body.dispose();
    this.shape.dispose();
    for (const child of this.childShapes) child.dispose();
    this.view.dispose();
  }

  /** Swap collision geometry without losing the body's velocity. */
  protected replaceShape(shape: PhysicsShape): void {
    const old = this.shape;
    shape.filterMembershipMask = old.filterMembershipMask;
    shape.filterCollideMask = old.filterCollideMask;
    this.shape = shape;
    this.body.shape = shape;
    old.dispose();
  }

  protected setLayer(layer: number): void {
    for (const shape of [this.shape, ...this.childShapes]) {
      shape.filterMembershipMask = layer;
      shape.filterCollideMask = COLLIDES[layer];
    }
  }
}

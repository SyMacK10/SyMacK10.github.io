import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import type { PhysicsShape } from '@babylonjs/core/Physics/v2/physicsShape';
import type { OrientedBox } from '../core/math';
import { COLLIDES, Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { EntityView } from './EntityView';

export type EntityKind = 'enemy' | 'prop';

export interface EntityOptions {
  kind: EntityKind;
  type: string;
  view: EntityView;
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
}

const WHITE = new Color3(1, 1, 1);
/** After a throw, how long the body ignores the player it was launched past. */
const THROW_GRACE = 0.35;
/** A thrown body counts as a projectile until it slows down or this runs out. */
const THROWN_TIME = 4;

export class Entity {
  readonly kind: EntityKind;
  readonly type: string;
  readonly view: EntityView;
  readonly body: PhysicsBody;
  readonly shape: PhysicsShape;
  readonly maxHealth: number;
  /** Infinity for fixed props. Survives death, unlike `weight`. */
  readonly mass: number;
  weight: number | undefined;
  health: number;
  held = false;
  disposed = false;
  /** Velocity before the latest physics step; contacts are resolved by the time we hear of them. */
  readonly lastVelocity = Vector3.Zero();

  private readonly layer: number;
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
    const mesh = this.view.mesh;
    mesh.rotationQuaternion ??= Quaternion.Identity();
    this.box = { center: mesh.position.clone(), rotation: mesh.rotationQuaternion, half: options.half };

    const dynamic = this.weight !== undefined;
    this.body = new PhysicsBody(
      mesh,
      dynamic ? PhysicsMotionType.DYNAMIC : PhysicsMotionType.STATIC,
      false,
      mesh.getScene(),
    );
    this.body.shape = this.shape;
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

  get alive(): boolean {
    return !this.disposed && this.health > 0;
  }

  get grabbable(): boolean {
    return this.weight !== undefined && !this.disposed;
  }

  get thrown(): boolean {
    return this.thrownTimer > 0;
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
    this.setLayer(Layer.Held);
    this.body.setGravityFactor(0);
    this.body.setAngularDamping(2.5);
  }

  /** Stop holding, keeping whatever velocity the body has. */
  onReleased(): void {
    this.held = false;
    this.graceTimer = THROW_GRACE;
    this.body.setGravityFactor(1);
    this.body.setAngularDamping(this.angularDamping);
  }

  launch(velocity: Vector3, curve: Vector3, curveTime: number): void {
    this.body.setLinearDamping(0);
    this.body.setLinearVelocity(velocity);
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
      const v = this.velocity();
      this.body.setLinearVelocity(v.addInPlaceFromFloats(this.curve.x * step, this.curve.y * step, this.curve.z * step));
    }
    if (this.graceTimer > 0 && !this.held) {
      this.graceTimer -= dt;
      if (this.graceTimer <= 0) this.setLayer(this.layer);
    }
    if (this.thrownTimer > 0) {
      this.thrownTimer -= dt;
      if (this.thrownTimer <= 0 || this.velocity().lengthSquared() < 1) {
        this.thrownTimer = 0;
        this.body.setLinearDamping(0.02);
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
    return this.flashAmount * 0.8;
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
    this.body.dispose();
    this.shape.dispose();
    for (const child of this.childShapes) child.dispose();
    this.view.dispose();
  }

  protected setLayer(layer: number): void {
    for (const shape of [this.shape, ...this.childShapes]) {
      shape.filterMembershipMask = layer;
      shape.filterCollideMask = COLLIDES[layer];
    }
  }
}

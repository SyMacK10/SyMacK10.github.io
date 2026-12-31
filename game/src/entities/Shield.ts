import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import { propOptions } from './createProp';
import { Entity } from './Entity';
import type { ViewFactory } from './EntityView';

/** Weight reported while nobody could possibly rip it loose. */
const FIRM = 9999;

export interface ShieldHolder {
  readonly mass: number;
  onShieldLost(): void;
  /** Something hit the shield; the arm behind it feels it. */
  onShieldHit(impulse: number, from: Vector3): void;
}

/** A shield on someone's arm. Rip it off, or break it, and it is one more loose prop. */
export class Shield extends Entity {
  private holder: ShieldHolder | null;
  private readonly liftWeight: number | undefined;

  constructor(physics: PhysicsWorld, views: ViewFactory, type: string, position: Vector3, holder: ShieldHolder) {
    super(physics, { ...propOptions(views, type, position, 0), motion: PhysicsMotionType.ANIMATED, layer: Layer.Guard });
    this.holder = holder;
    this.liftWeight = this.weight;
  }

  get carried(): boolean {
    return this.holder !== null;
  }

  override get liftable(): boolean {
    return this.weight !== FIRM;
  }

  override get impactMass(): number {
    return this.holder?.mass ?? this.mass;
  }

  /** A firm grip cannot be broken by lifting. */
  setFirm(firm: boolean): void {
    if (this.holder) this.weight = firm ? FIRM : this.liftWeight;
  }

  takeBlow(impulse: number, from: Vector3): void {
    this.holder?.onShieldHit(impulse, from);
  }

  follow(position: Vector3, rotation: Quaternion): void {
    if (this.holder) this.body.setTargetTransform(position, rotation);
  }

  override onGrabbed(): void {
    this.detach();
    super.onGrabbed();
  }

  /** Fall from the holder's arm. */
  detach(): void {
    const { holder } = this;
    if (!holder) return;
    this.holder = null;
    this.weight = this.liftWeight;
    this.layer = Layer.Prop;
    this.setLayer(Layer.Prop);
    this.body.setMotionType(PhysicsMotionType.DYNAMIC);
    this.setRotationLocked(false);
    // Enough to fall flat instead of balancing on its edge.
    this.body.setAngularVelocity(new Vector3(1.5, 0, Math.random() - 0.5).applyRotationQuaternionInPlace(this.view.mesh.rotationQuaternion ?? Quaternion.Identity()));
    holder.onShieldLost();
  }

  override dispose(): void {
    const { holder } = this;
    this.holder = null;
    super.dispose();
    holder?.onShieldLost();
  }
}

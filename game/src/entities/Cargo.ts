import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { BodyView } from './BodyView';
import { propOptions } from './createProp';
import { Entity } from './Entity';
import type { ViewFactory } from './EntityView';

const PUSH_DOWN = 5;
/** Two and a half tonnes on the head is worse than its speed suggests. */
const FALL_POWER = 5;

/** A container hanging from a crane, until its hook is broken. Then it is one more very heavy prop. */
export class Cargo extends Entity {
  private hanging = true;
  private cable: BodyView | null = null;
  private hook: Entity | null = null;

  constructor(physics: PhysicsWorld, views: ViewFactory, position: Vector3, yaw: number) {
    super(physics, { ...propOptions(views, 'cargo', position, yaw), motion: PhysicsMotionType.ANIMATED });
  }

  override get liftable(): boolean {
    return !this.hanging;
  }

  /** Falls once `hook` is broken, and takes the cable with it. */
  hangFrom(hook: Entity, cable: BodyView): void {
    this.hook = hook;
    this.cable = cable;
  }

  override update(dt: number): void {
    if (this.hook?.disposed) this.drop();
    super.update(dt);
  }

  override dispose(): void {
    this.cable?.dispose();
    this.cable = null;
    super.dispose();
  }

  drop(): void {
    if (!this.hanging || this.disposed) return;
    this.hanging = false;
    this.hook = null;
    this.cable?.dispose();
    this.cable = null;
    this.body.setMotionType(PhysicsMotionType.DYNAMIC);
    this.setRotationLocked(false);
    // Counts as the player's throw: whatever it lands on is their doing.
    this.launch(new Vector3(0, -PUSH_DOWN, 0), Vector3.Zero(), 0);
    this.power = FALL_POWER;
    this.body.setAngularVelocity(new Vector3(0.15, 0, 0.1).applyRotationQuaternionInPlace(this.view.mesh.rotationQuaternion ?? Quaternion.Identity()));
  }
}

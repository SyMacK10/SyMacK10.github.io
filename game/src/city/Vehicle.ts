import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { Entity } from '../entities/Entity';
import { EntityView } from '../entities/EntityView';
import type { ViewFactory } from '../entities/EntityView';
import { propOptions } from '../entities/createProp';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { Glow } from './dressing';

/** A hit worth this much damage takes the wheel out of the driver's hands. */
const SHAKEN = 120;
/** Faster than this it does not stop for what it touches. */
const FAST = 2.5;

/** A car with someone at the wheel, until it is lifted or hit hard. Then it is one more heavy prop. */
export class Vehicle extends Entity {
  driven = true;
  speed = 0;
  braking = false;
  readonly length: number;
  readonly width: number;
  readonly tall: number;
  /** Who has been run into and should not be again. */
  readonly struck = new Set<unknown>();
  private fast = false;
  private readonly heading: Quaternion;

  constructor(
    physics: PhysicsWorld,
    views: ViewFactory,
    type: string,
    position: Vector3,
    readonly yaw: number,
    color: string | undefined,
    driven = true,
  ) {
    super(physics, { ...propOptions(views, type, position, yaw), ...(driven ? { motion: PhysicsMotionType.ANIMATED } : {}) });
    this.driven = driven;
    const { half } = this.getBox();
    this.length = half.z * 2;
    this.width = half.x * 2;
    this.tall = half.y * 2;
    this.heading = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
    if (color && this.view instanceof EntityView) this.view.paint(Color3.FromHexString(color).toLinearSpace());
  }

  /** Where the driver wants it at the end of this step. */
  drive(to: Vector3): void {
    this.body.setTargetTransform(to, this.heading);
    const fast = this.speed > FAST;
    if (fast === this.fast) return;
    this.fast = fast;
    this.struck.clear();
    // At speed it shoves the player aside in code; standing, it is as solid as anything.
    this.setLayer(fast ? Layer.Giant : Layer.Prop);
  }

  /** From here on physics has it. */
  lose(): void {
    if (!this.driven || this.disposed) return;
    this.driven = false;
    this.setLayer(this.held ? Layer.Held : Layer.Prop);
    this.body.setMotionType(PhysicsMotionType.DYNAMIC);
    this.setRotationLocked(false);
    this.body.setLinearVelocity(new Vector3(Math.sin(this.yaw) * this.speed, 0, Math.cos(this.yaw) * this.speed));
  }

  override onGrabbed(): void {
    super.onGrabbed();
    this.lose();
  }

  override launch(velocity: Vector3, curve: Vector3, curveTime: number): void {
    this.lose();
    super.launch(velocity, curve, curveTime);
  }

  override damage(amount: number): boolean {
    if (amount > SHAKEN) this.lose();
    return super.damage(amount);
  }

  override updateView(dt: number): void {
    super.updateView(dt);
    if (this.view instanceof EntityView) this.view.lamps = this.driven ? (this.braking ? 1 : 0.28) : 0.05;
  }

  /** Halos around its lamps. */
  shine(out: Glow[]): void {
    if (!this.driven) return;
    const { x, y, z } = this.position;
    const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    const [half, side, high] = [this.length / 2, this.width * 0.37, this.tall > 2.6 ? 0.78 : this.tall > 1.6 ? 0.78 : 0.6];
    for (const k of [-side, side]) {
      out.push({ at: [x + s * half + c * k, y + high, z + c * half - s * k], color: '#fff0d6', size: 3.4, strength: 0.85, way: [s, 0, c] });
      out.push({ at: [x - s * half + c * k, y + high + 0.2, z - c * half - s * k], color: '#ff2a1c', size: this.braking ? 2.5 : 1.3, strength: this.braking ? 0.9 : 0.5, way: [-s, 0, -c] });
    }
  }
}

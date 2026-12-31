import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, damp, directionFromAngles, wrapAngle } from '../core/math';
import type { PlayerDef } from '../data';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { Player } from '../entities/Player';

const SKIN = 0.03;
/** Seconds of look history that count as a swing. */
const SWING_WINDOW = 0.07;
/** Turn rates in rad/s: below the first is ordinary aiming, the second is a full swing. */
const SWING_MIN = 1;
const SWING_MAX = 7;
/** Closer than this the player's head fills the view, so it fades. */
const FADE_DISTANCE = 2.4;
const GONE_DISTANCE = 0.9;

export interface Swing {
  /** World-space direction the view is sweeping, perpendicular to the aim. */
  direction: Vector3;
  /** 0 = steady aim, 1 = full swing. */
  amount: number;
}

/**
 * Over-the-shoulder camera. A sphere is swept from inside the player's capsule to the shoulder
 * and from there back to the camera, so the lens can never end up inside or behind a wall.
 */
export class CameraRig {
  readonly camera: TargetCamera;
  yaw = 0;
  pitch = 0;
  /** Reticle direction, without shake. */
  readonly forward = new Vector3(0, 0, 1);
  /** Tilt to the side, for someone about to fall over. */
  roll = 0;
  /** Scales every shake, to taste. */
  shake = 1;
  /** Current distance behind the shoulder. */
  distance = 0;

  private shoulderReach = 1;
  private yawRate = 0;
  private pitchRate = 0;
  private trauma = 0;
  private shakeTime = 0;
  private readonly pivot = new Vector3();
  private readonly right = new Vector3();

  constructor(
    scene: Scene,
    private readonly physics: PhysicsWorld,
    private readonly def: PlayerDef['camera'],
  ) {
    this.camera = new TargetCamera('camera', Vector3.Zero(), scene);
    this.camera.minZ = 0.06;
    this.camera.maxZ = 200;
    this.camera.fov = def.fov;
    // Otherwise Babylon only refreshes "up" when roll changes, and a finished shake leaves a tilt.
    this.camera.updateUpVectorFromRotation = true;
  }

  get position(): Vector3 {
    return this.camera.position;
  }

  reset(yaw = 0): void {
    this.yaw = yaw;
    this.pitch = this.roll = 0;
    this.yawRate = this.pitchRate = this.trauma = 0;
    directionFromAngles(this.yaw, this.pitch, this.forward);
  }

  /** Call once per frame, even with no input, so the swing decays. */
  look(yaw: number, pitch: number, dt: number): void {
    const before = this.pitch;
    this.yaw = wrapAngle(this.yaw + yaw);
    this.pitch = clamp(this.pitch + pitch, this.def.minPitch, this.def.maxPitch);
    if (dt > 0) {
      const k = damp(1 / SWING_WINDOW, dt);
      this.yawRate += (yaw / dt - this.yawRate) * k;
      this.pitchRate += ((this.pitch - before) / dt - this.pitchRate) * k;
    }
    directionFromAngles(this.yaw, this.pitch, this.forward);
  }

  get swing(): Swing {
    const rate = Math.hypot(this.yawRate * Math.cos(this.pitch), this.pitchRate);
    const amount = clamp((rate - SWING_MIN) / (SWING_MAX - SWING_MIN), 0, 1);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = Vector3.Cross(this.forward, this.right);
    const direction = this.right
      .scale(this.yawRate * Math.cos(this.pitch))
      .addInPlace(up.scaleInPlace(this.pitchRate))
      .normalize();
    return { direction, amount };
  }

  /** Put the lens somewhere and look at something, for scenes. */
  film(from: Vector3, at: Vector3): void {
    const d = at.subtract(from);
    this.camera.position.copyFrom(from);
    this.camera.rotation.set(-Math.atan2(d.y, Math.hypot(d.x, d.z)), Math.atan2(d.x, d.z), 0);
  }

  /** `amount` 0..1; repeated hits add up but never exceed 1. */
  addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number, player: Player, targetDistance: number): void {
    const def = this.def;
    const radius = def.collisionRadius;
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const base = player.position;
    const shoulder = this.right.scale(def.shoulder).addInPlaceFromFloats(0, def.height, 0);
    const toShoulder = base.add(shoulder);
    this.shoulderReach = approach(
      this.shoulderReach,
      this.clear(base, toShoulder, radius),
      1,
      def.returnRate,
      dt,
    );
    shoulder.scaleToRef(this.shoulderReach, this.pivot).addInPlace(base);

    const end = this.pivot.subtract(this.forward.scale(targetDistance));
    const free = this.clear(this.pivot, end, radius) * targetDistance;
    this.distance = approach(this.distance, free, targetDistance, def.returnRate, dt);
    this.pivot.subtractToRef(this.forward.scale(this.distance), this.camera.position);

    this.applyRotation(dt);
    const gap = Vector3.Distance(this.camera.position, base);
    player.setAlpha(clamp((gap - GONE_DISTANCE) / (FADE_DISTANCE - GONE_DISTANCE), 0, 1));
  }

  private clear(from: Vector3, to: Vector3, radius: number): number {
    const length = Vector3.Distance(from, to);
    if (length < 1e-4) return 1;
    const fraction = this.physics.sphereCast(from, to, radius, Layer.World);
    return fraction >= 1 ? 1 : Math.max(0, fraction - SKIN / length);
  }

  /** Shake only turns the camera; moving it could push the lens through a wall. */
  private applyRotation(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    this.shakeTime += dt;
    const s = this.trauma * this.trauma * this.shake;
    const t = this.shakeTime;
    const wobble = (f: number, phase: number) => Math.sin(t * f + phase) * 0.6 + Math.sin(t * f * 1.73 + phase * 2) * 0.4;
    this.camera.rotation.set(
      -this.pitch + s * 0.035 * wobble(61, 1),
      this.yaw + s * 0.035 * wobble(53, 2),
      this.roll + s * 0.05 * wobble(47, 3),
    );
  }
}

/** Pull in at once, ease back out. */
function approach(current: number, limit: number, target: number, rate: number, dt: number): number {
  if (current >= limit) return limit;
  return Math.min(limit, current + (target - current) * damp(rate, dt));
}

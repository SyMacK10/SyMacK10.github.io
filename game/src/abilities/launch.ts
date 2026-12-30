import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp } from '../core/math';

/** The launch force slider is the throw speed of a body this heavy. */
const REFERENCE_WEIGHT = 60;
/** Extra speed at full swing, per unit of swing bonus. */
const SPEED_BONUS = 0.8;
/** Sideways launch angle in radians at full swing, per unit of swing bonus. */
const CURVE_ANGLE = 0.6;
/** Beyond this distance, stop raising the arc: a throw at the sky should not become a lob. */
const MAX_DROP_TIME = 1.6;

export interface LaunchInput {
  from: Vector3;
  target: Vector3;
  weight: number;
  force: number;
  gravity: number;
  swingDirection: Vector3;
  /** 0..1 */
  swingAmount: number;
  swingBonus: number;
}

export interface Launch {
  velocity: Vector3;
  /** Sideways acceleration that bends the path back onto the target. */
  curve: Vector3;
  duration: number;
  speed: number;
}

/** Lighter bodies fly faster, but far less than a true constant impulse would give. */
export function launchSpeed(weight: number, force: number): number {
  return force * clamp((REFERENCE_WEIGHT / weight) ** 0.3, 0.6, 1.4);
}

/**
 * Solves for a flight that passes through the target. A swing throws the body out to that side
 * and curves it back, so it can bend around cover and still land on the reticle.
 */
export function solveLaunch(input: LaunchInput): Launch {
  const path = input.target.subtract(input.from);
  const distance = Math.max(0.01, path.length());
  const direction = path.scale(1 / distance);

  const side = input.swingDirection.subtract(direction.scale(Vector3.Dot(input.swingDirection, direction)));
  const sideLength = side.length();
  const swing = sideLength > 1e-3 ? input.swingAmount * input.swingBonus : 0;
  if (swing > 0) side.scaleInPlace(1 / sideLength);
  else side.setAll(0);

  const speed = launchSpeed(input.weight, input.force) * (1 + SPEED_BONUS * swing);
  const angle = Math.min(1, CURVE_ANGLE * swing);
  const along = speed * Math.cos(angle);
  const across = speed * Math.sin(angle);
  const duration = distance / along;

  const velocity = direction.scale(along).addInPlace(side.scale(across));
  velocity.y += (input.gravity * Math.min(duration, MAX_DROP_TIME)) / 2;
  return { velocity, curve: side.scale((-2 * across) / duration), duration, speed };
}

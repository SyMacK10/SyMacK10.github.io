import { Vector3 } from '@babylonjs/core/Maths/math.vector';

/** How briskly a body follows the aim. Falls with weight, so heavy bodies trail further behind. */
export function followRate(weight: number, base: number, drag: number): number {
  return base / (drag * (0.6 + weight / 90));
}

/**
 * Velocity that carries a body towards `target` like a critically damped spring: it lags, then
 * settles without overshoot. The gains place both poles of the *discrete* step at exp(-rate dt),
 * so the feel does not depend on frame rate.
 */
export function holdVelocity(
  position: Vector3,
  velocity: Vector3,
  target: Vector3,
  targetVelocity: Vector3,
  rate: number,
  maxSpeed: number,
  dt: number,
  out: Vector3,
): Vector3 {
  const pole = Math.exp(-rate * dt);
  const keep = pole * pole;
  const pull = (1 - pole) ** 2 / dt;
  const solve = (x: number, v: number, vt: number) => vt + keep * (v - vt) - pull * x;
  out.set(
    solve(position.x - target.x, velocity.x, targetVelocity.x),
    solve(position.y - target.y, velocity.y, targetVelocity.y),
    solve(position.z - target.z, velocity.z, targetVelocity.z),
  );
  const speed = out.length();
  return speed > maxSpeed ? out.scaleInPlace(maxSpeed / speed) : out;
}

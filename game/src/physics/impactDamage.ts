/** Closing speeds below this never hurt anything: walking into a crate, a crate settling. */
export const MIN_IMPACT_SPEED = 6;
const DAMAGE_PER_IMPULSE = 0.2;

export function reducedMass(a: number, b: number): number {
  if (!Number.isFinite(b)) return a;
  return (a * b) / (a + b);
}

/** Damage dealt to each side of a hit. Pass Infinity for static geometry. */
export function impactDamage(speed: number, massA: number, massB: number): number {
  return Math.max(0, speed - MIN_IMPACT_SPEED) * reducedMass(massA, massB) * DAMAGE_PER_IMPULSE;
}

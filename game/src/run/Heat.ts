import { clamp, lerp } from '../core/math';
import { HEAT } from '../data';

/** How badly the agency wants you, 0 to 100. Rises with time and takedowns; starts over in each district. */
export class Heat {
  value = 0;

  /** Enemies kept on the player at no heat and at full heat. */
  constructor(readonly active: readonly number[]) {}

  get share(): number {
    return this.value / HEAT.wardenAt;
  }

  /** Enemies the agency tries to keep on you. */
  get wanted(): number {
    return Math.min(HEAT.activeCap, Math.round(lerp(this.active[0], this.active[1], this.share)));
  }

  /** Seconds between reinforcements. */
  get interval(): number {
    return lerp(HEAT.spawnInterval[0], HEAT.spawnInterval[1], this.share);
  }

  get full(): boolean {
    return this.value >= HEAT.wardenAt;
  }

  tick(dt: number): void {
    this.add(HEAT.perSecond * dt);
  }

  add(amount: number): void {
    this.value = clamp(this.value + amount, 0, HEAT.wardenAt);
  }
}

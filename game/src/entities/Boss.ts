import type { BossDef } from '../data';
import { Enemy, type EnemyParts } from './Enemy';

/** Holds the exit of a district. Cannot be lifted, and no single hit takes much of it. */
export abstract class Boss extends Enemy {
  readonly info: BossDef;

  constructor(parts: EnemyParts) {
    super(parts);
    if (!parts.def.boss) throw new Error(`"${parts.type}" has no boss stats`);
    this.info = parts.def.boss;
  }

  /** The opening the player is waiting for. */
  abstract get open(): boolean;

  /** Multiplies damage taken right now. */
  protected get weakness(): number {
    return 1;
  }

  /** It takes more than that. */
  override flinch(): void {}

  override get liftable(): boolean {
    return false;
  }

  override damage(amount: number): boolean {
    // Infinity is a request to end it outright.
    if (Number.isFinite(amount)) amount = Math.min(amount * this.weakness, this.info.maxHit);
    return super.damage(amount);
  }
}

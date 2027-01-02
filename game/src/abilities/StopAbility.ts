import { clamp01 } from '../core/math';
import type { Ability, AbilityContext } from './Ability';

const LASTS = 4.5;
/** Charge per second and per takedown. */
const FILL = 1 / 50;
const PER_KILL = 0.06;

/** Nothing moves but the player. What is done to the others meanwhile happens to them afterwards. Press it again to let go sooner. */
export class StopAbility implements Ability {
  readonly id = 'stop';
  private charge = 1;
  private left = 0;

  constructor(private readonly ctx: AbilityContext) {
    ctx.events.on('death', ({ kind }) => {
      if (kind === 'enemy' && !this.active) this.charge = clamp01(this.charge + PER_KILL);
    });
  }

  get ready(): number {
    return this.active ? this.left / LASTS : this.charge;
  }

  get active(): boolean {
    return this.left > 0;
  }

  press(): void {
    if (this.active) this.end();
    else if (this.charge >= 1) {
      this.charge = 0;
      this.left = LASTS;
      this.ctx.events.emit('timestop', { on: true, point: this.ctx.player.position.clone() });
    }
  }

  release(): void {}

  cancel(): void {
    if (this.active) this.end();
  }

  /** A new day. */
  refill(): void {
    this.charge = 1;
  }

  update(dt: number): void {
    if (!this.active) {
      this.charge = clamp01(this.charge + FILL * dt);
      return;
    }
    this.left -= dt;
    if (this.left <= 0) this.end();
  }

  private end(): void {
    this.left = 0;
    this.ctx.events.emit('timestop', { on: false, point: this.ctx.player.position.clone() });
  }
}

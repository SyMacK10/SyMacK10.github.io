import type { Ability, AbilityContext } from './Ability';

const FUEL = 2.6;
/** The first moments still climb; after that it holds its height. */
const CLIMB = 0.7;

/** Shares its button with jump: keep it held and the jump turns into a hover. */
export class HoverAbility implements Ability {
  readonly id = 'hover';
  private down = false;
  private fuel = FUEL;

  constructor(private readonly ctx: AbilityContext) {}

  get ready(): number {
    return this.fuel / FUEL;
  }

  get active(): boolean {
    return this.ctx.player.hover !== null;
  }

  press(): void {
    this.down = true;
  }

  release(): void {
    this.down = false;
    this.ctx.player.hover = null;
  }

  cancel(): void {
    this.release();
  }

  update(dt: number): void {
    const { player } = this.ctx;
    if (player.grounded) this.fuel = FUEL;
    // Wait for the top of the jump, so holding the button never cuts it short.
    const starts = player.hover !== null || player.velocity.y < 1.5;
    if (!this.down || player.grounded || player.flying || this.fuel <= 0 || !starts) {
      player.hover = null;
      return;
    }
    this.fuel = Math.max(0, this.fuel - dt);
    player.hover = this.fuel > FUEL - CLIMB ? 1 : 0;
  }
}

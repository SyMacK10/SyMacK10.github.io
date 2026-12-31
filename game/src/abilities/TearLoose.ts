import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import type { Warden } from '../entities/Warden';
import type { AbilityContext } from './Ability';

export const PULLS = 3;
/** Seconds of steady pulling for one of the three. */
const PULL_TIME = 2.6;
/** Backing away or swinging the view pulls this much faster. */
const EFFORT = 1.2;
const BREAK_RANGE = 26;

/** The finisher: a broken Warden is pulled off its feet in three pulls. What is done stays done. */
export class TearLoose {
  target: Warden | null = null;
  private health = 0;

  constructor(private readonly ctx: AbilityContext) {}

  begin(warden: Warden): void {
    this.target = warden;
    this.health = this.ctx.player.health;
    warden.view.setOutline('held');
    this.ctx.events.emit('grab', { entity: warden });
  }

  end(): void {
    if (this.target && !this.target.disposed) this.target.view.setOutline('none');
    this.target = null;
  }

  /** True while pulling. */
  update(dt: number): boolean {
    const { target: warden, ctx } = this;
    if (!warden) return false;
    const { player, camera, beams, events } = ctx;
    const chest = warden.position.add(new Vector3(0, 1, 0));
    const line = chest.subtract(player.position);
    // Being hit breaks the hold, but not the progress.
    const hit = player.health < this.health;
    this.health = player.health;
    if (hit || warden.disposed || !warden.broken || warden.loose || line.length() > BREAK_RANGE) {
      this.end();
      return false;
    }
    const hand = player.position.add(new Vector3(0, 0.6, 0));
    beams.show(hand, chest, 0.12 + 0.05 * Math.sin(warden.pulled * 90), 'pull');
    line.y = 0;
    line.normalize();
    const away = clamp01(-(player.velocity.x * line.x + player.velocity.z * line.z) / 5);
    const before = Math.floor(warden.pulled);
    warden.pulled = Math.min(PULLS, warden.pulled + (dt / PULL_TIME) * (1 + EFFORT * Math.max(away, camera.swing.amount)));
    if (Math.floor(warden.pulled) === before) return true;
    // One pull done: the grip slips, and has to be taken again.
    events.emit('yank', { entity: warden, point: chest });
    events.emit('thud', { point: warden.position.clone(), strength: 1 });
    this.end();
    warden.onPull();
    return false;
  }
}

import { clamp01 } from '../core/math';
import { STORY } from '../data';
import type { Game } from '../Game';

/** Metres to walk before it happens, and the longest it waits for someone who does not walk. */
const WALK = 11;
const PATIENCE = 30;
/** Share of running speed: this is still an ordinary morning. */
const PACE = 0.36;
const LINE_TIME = 4.2;
const FAINT = 2.4;

/** The very first minute, played once: an ordinary walk to work, until it is not. */
export class Prologue {
  private time = 0;
  private fainting = 0;
  private readonly from: number;

  constructor(private readonly game: Game) {
    this.from = game.player.position.z;
  }

  get caption(): { text: string; alpha: number } {
    const lines = STORY.prologue;
    const t = this.time - 0.8;
    const i = Math.floor(t / LINE_TIME);
    const text = t >= 0 ? lines[i] : undefined;
    if (!text || this.fainting > 0) return { text: '', alpha: 0 };
    const into = t - i * LINE_TIME;
    return { text, alpha: clamp01(into * 2) * clamp01((LINE_TIME - into) * 2.5) };
  }

  /** 0 in daylight, 1 when the eyes are shut. */
  get dark(): number {
    return Math.max(1 - clamp01(this.time / 1.2), clamp01(this.fainting / FAINT) ** 2);
  }

  /** Share of full speed the legs still obey. */
  get pace(): number {
    return this.awake ? PACE : 0;
  }

  get awake(): boolean {
    return this.fainting === 0;
  }

  /** True when it is over. */
  update(dt: number): boolean {
    this.time += dt;
    const { player, camera } = this.game;
    const walked = Math.abs(player.position.z - this.from);
    const said = this.time > LINE_TIME * 1.4;
    if (this.fainting === 0 && ((walked > WALK && said) || this.time > PATIENCE)) this.fainting = dt;
    if (this.fainting === 0) return false;
    this.fainting += dt;
    const k = clamp01(this.fainting / FAINT);
    camera.roll = 0.5 * k * k;
    camera.addShake(dt * 3 * k);
    return k >= 1;
  }
}

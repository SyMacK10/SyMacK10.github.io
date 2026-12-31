import type { Quality } from '../core/settings';

export type Level = Exclude<Quality, 'auto'>;
export const LEVELS: readonly Level[] = ['high', 'medium', 'low'];

/** What each level draws: the most pixels per screen point, and the size of the shadow map, 0 for none. */
export const DETAIL: Record<Level, { sharpness: number; shadows: number }> = {
  high: { sharpness: 1.5, shadows: 2048 },
  medium: { sharpness: 1, shadows: 1024 },
  low: { sharpness: 0.7, shadows: 0 },
};

/** Slower than this is worth doing something about, in ms. Leaves room for 50 Hz screens. */
const SLOW = 22;
const FRAMES = 150;
/** After a change, new textures and shaders take a moment. */
const SETTLE = 40;
const WORTH_IT = 0.93;

/** Watches frame times and steps down when they are too long. Goes back up only if stepping down did not help. */
export class AutoQuality {
  level: Level = 'high';
  private times: number[] = [];
  private skip = SETTLE;
  /** The usual frame time before the last step down. */
  private before: number | null = null;
  private done = false;

  /** One frame of play. True when the level changed. */
  frame(ms: number): boolean {
    if (this.done) return false;
    if (this.skip-- > 0) return false;
    this.times.push(ms);
    if (this.times.length < FRAMES) return false;
    const usual = this.times.sort((a, b) => a - b)[FRAMES >> 1];
    this.times = [];
    const at = LEVELS.indexOf(this.level);
    if (this.before !== null && usual > this.before * WORTH_IT) {
      // Something else is the limit: a capped screen, or the processor. Give the picture back.
      this.done = true;
      this.level = LEVELS[at - 1];
      return true;
    }
    this.before = null;
    if (usual <= SLOW || at === LEVELS.length - 1) return false;
    this.before = usual;
    this.level = LEVELS[at + 1];
    this.skip = SETTLE;
    return true;
  }
}

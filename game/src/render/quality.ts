import type { Quality } from '../core/settings';
import type { Looks } from './occlusion';

export type Level = Exclude<Quality, 'auto'>;
export const LEVELS: readonly Level[] = ['high', 'medium', 'low'];

export interface Detail {
  /** The most pixels per screen point. */
  sharpness: number;
  /** Size of the shadow map, or 0 for no shadows. */
  shadows: number;
  /** Shadows that are sharp at the foot of what casts them and soften further away. Otherwise all edges are the same. */
  soften: boolean;
  /** Grain and joints in floors and walls that catch the light. */
  relief: boolean;
  /** Corners and gaps get less light from around them. How closely to look for what is in the way, or null not to. */
  occlusion: Looks | null;
  /** Wet streets show what stands and drives on them. Otherwise only the sky. */
  reflections: boolean;
}

/** What each level draws. */
export const DETAIL: Record<Level, Detail> = {
  high: { sharpness: 1.5, shadows: 2048, soften: true, relief: true, occlusion: { lines: 2, steps: 3 }, reflections: true },
  medium: { sharpness: 1, shadows: 1024, soften: false, relief: true, occlusion: null, reflections: false },
  low: { sharpness: 0.7, shadows: 0, soften: false, relief: false, occlusion: null, reflections: false },
};

/** What can be switched off by itself, to see what it is worth and what it costs. */
export const EFFECTS = {
  shadows: { name: 'Shadows', off: { shadows: 0 } },
  softness: { name: 'Shadows that soften', off: { soften: false } },
  relief: { name: 'Relief in floors and walls', off: { relief: false } },
  occlusion: { name: 'Ambient occlusion', off: { occlusion: null } },
  reflections: { name: 'Reflections in wet streets', off: { reflections: false }, downtown: true },
} satisfies Record<string, { name: string; off: Partial<Detail>; downtown?: boolean }>;
export type Effect = keyof typeof EFFECTS;
export const EFFECT_IDS = Object.keys(EFFECTS) as Effect[];

export function without(detail: Detail, effects: Iterable<Effect>): Detail {
  const out = { ...detail };
  for (const effect of effects) Object.assign(out, EFFECTS[effect].off);
  return out;
}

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

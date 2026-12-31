import { clamp } from './math';

export const TUNING_DEFS = {
  grabRange: { label: 'Grab range', min: 4, max: 40, step: 1, default: 16 },
  drag: { label: 'Drag', min: 0.3, max: 3, step: 0.05, default: 1 },
  launchForce: { label: 'Launch force', min: 8, max: 60, step: 1, default: 27 },
  swingBonus: { label: 'Swing bonus', min: 0, max: 1.5, step: 0.05, default: 0.6 },
  aimAssist: { label: 'Aim assist', min: 0, max: 1, step: 0.05, default: 0.5 },
  cameraDistance: { label: 'Camera distance', min: 1.5, max: 8, step: 0.1, default: 4.6 },
  stickSensitivity: { label: 'Stick sensitivity', min: 0.3, max: 2.5, step: 0.05, default: 1 },
} as const;

export type TuningKey = keyof typeof TUNING_DEFS;
export const TUNING_KEYS = Object.keys(TUNING_DEFS) as TuningKey[];

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const STORAGE_KEY = 'grab-and-launch.tuning';

/** Live gameplay values behind the debug sliders. Saved between visits when a store is given. */
export class Tuning {
  private readonly values = Object.fromEntries(
    TUNING_KEYS.map((k) => [k, TUNING_DEFS[k].default as number]),
  ) as Record<TuningKey, number>;

  constructor(private readonly store?: Store) {
    try {
      const saved = JSON.parse(store?.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
      for (const key of TUNING_KEYS) {
        const v = saved[key];
        if (typeof v === 'number' && Number.isFinite(v)) this.assign(key, v);
      }
    } catch {
      // Unreadable storage: keep defaults.
    }
  }

  get(key: TuningKey): number {
    return this.values[key];
  }

  set(key: TuningKey, value: number): void {
    this.assign(key, value);
    this.save();
  }

  reset(): void {
    for (const key of TUNING_KEYS) this.values[key] = TUNING_DEFS[key].default;
    this.save();
  }

  private assign(key: TuningKey, value: number): void {
    this.values[key] = clamp(value, TUNING_DEFS[key].min, TUNING_DEFS[key].max);
  }

  private save(): void {
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      // Storage full or blocked: sliders still work for this visit.
    }
  }
}

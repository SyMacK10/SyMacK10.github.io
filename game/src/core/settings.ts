import { clamp } from './math';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const STORAGE_KEY = 'grab-and-launch.settings';

export const QUALITIES = ['auto', 'high', 'medium', 'low'] as const;
export type Quality = (typeof QUALITIES)[number];

export interface SettingValues {
  /** Volumes, 0 to 1. */
  master: number;
  music: number;
  effects: number;
  /** Multiplies mouse travel. */
  mouse: number;
  invertY: boolean;
  /** Vertical field of view in degrees. */
  fov: number;
  shake: number;
  vibration: boolean;
  quality: Quality;
  fps: boolean;
}

export type SettingKey = keyof SettingValues;

const DEFAULTS: SettingValues = {
  master: 0.8, music: 0.7, effects: 0.9, mouse: 1, invertY: false, fov: 57, shake: 1, vibration: true, quality: 'auto', fps: false,
};

export const SETTING_RANGES = {
  master: [0, 1, 0.05], music: [0, 1, 0.05], effects: [0, 1, 0.05], mouse: [0.2, 3, 0.05], fov: [45, 80, 1], shake: [0, 1, 0.1],
} as const satisfies Partial<Record<SettingKey, readonly [min: number, max: number, step: number]>>;

/** What a player may set to taste. Never changes the rules. Saved between visits when a store is given. */
export class Settings {
  private readonly values: SettingValues = { ...DEFAULTS };
  private readonly watchers: (() => void)[] = [];

  constructor(private readonly store?: Store) {
    try {
      const saved = JSON.parse(store?.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
      for (const key of Object.keys(DEFAULTS) as SettingKey[]) this.assign(key, saved[key]);
    } catch {
      // Unreadable storage: keep defaults.
    }
  }

  get<K extends SettingKey>(key: K): SettingValues[K] {
    return this.values[key];
  }

  set<K extends SettingKey>(key: K, value: SettingValues[K]): void {
    this.assign(key, value);
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      // Storage full or blocked: lasts for this visit.
    }
    for (const watcher of this.watchers) watcher();
  }

  /** Called now and after every change. */
  watch(watcher: () => void): void {
    this.watchers.push(watcher);
    watcher();
  }

  /** Anything of the wrong kind is ignored. */
  private assign(key: SettingKey, value: unknown): void {
    if (typeof value !== typeof DEFAULTS[key]) return;
    if (key === 'quality') {
      if (QUALITIES.includes(value as Quality)) this.values.quality = value as Quality;
      return;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return;
      const [min, max] = SETTING_RANGES[key as keyof typeof SETTING_RANGES];
      value = clamp(value, min, max);
    }
    (this.values as unknown as Record<string, unknown>)[key] = value;
  }
}

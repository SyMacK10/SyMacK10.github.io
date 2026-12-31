import { BUILD_RANGE, HEIGHT_RANGE, type Cast, type LookChange } from '../assets/Cast';

const HERO = 'hero';
const ZONES: Record<string, string> = {
  skin: 'Skin', hair: 'Hair', top: 'Jacket', plates: 'Armour', trousers: 'Trousers', straps: 'Boots and straps',
};

const hex = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Changes the hero while paused. The real character creator comes with milestone 4; this drives the same data. */
export class HeroPanel {
  readonly root: HTMLElement;
  private readonly refreshers: (() => void)[] = [];

  constructor(
    private readonly cast: Cast,
    private readonly save: (look: LookChange) => void,
  ) {
    this.root = document.createElement('section');
    this.root.id = 'hero-look';
    const title = document.createElement('h2');
    title.textContent = 'Hero';
    this.root.append(title);
    this.slider('Height', 'height', HEIGHT_RANGE);
    this.slider('Build', 'build', BUILD_RANGE);
    const averages = cast.pack.zones[cast.look(HERO)?.skin ?? ''] ?? {};
    for (const [zone, label] of Object.entries(ZONES)) if (averages[zone]) this.color(label, zone, hex(averages[zone]));

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Original look';
    reset.addEventListener('click', () => {
      this.change({ colors: {}, build: 1, height: 1 });
      for (const refresh of this.refreshers) refresh();
      reset.blur();
    });
    this.root.append(reset);
  }

  private change(change: LookChange): void {
    this.cast.change(HERO, change);
    const { colors, build, height } = this.cast.look(HERO) ?? {};
    this.save({ colors, build, height });
  }

  private slider(label: string, key: 'build' | 'height', [min, max]: readonly [number, number]): void {
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', name: `hero-${key}`, min, max, step: 0.01 });
    const refresh = () => (input.value = String(this.cast.look(HERO)?.[key] ?? 1));
    refresh();
    input.addEventListener('input', () => this.change({ [key]: input.valueAsNumber }));
    this.row(label, input, refresh);
  }

  private color(label: string, zone: string, original: string): void {
    const input = document.createElement('input');
    Object.assign(input, { type: 'color', name: `hero-${zone}` });
    const refresh = () => (input.value = this.cast.look(HERO)?.colors?.[zone] ?? original);
    refresh();
    // On release, not on every step: each change repaints the whole texture.
    input.addEventListener('change', () => this.change({ colors: { ...this.cast.look(HERO)?.colors, [zone]: input.value } }));
    this.row(label, input, refresh);
  }

  private row(label: string, input: HTMLInputElement, refresh: () => void): void {
    const row = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = label;
    row.append(name, input);
    this.root.append(row);
    this.refreshers.push(refresh);
  }
}

import { HEIGHT_RANGE, type LookChange } from '../assets/Cast';
import type { Cast } from '../assets/Cast';
import { CREATOR, LOOKS } from '../data';
import type { Wardrobe } from '../render/dressCast';
import type { Page } from './Menu';
import type { Stage } from './Stage';

const HERO = 'hero';
const KEY = 'grab-and-launch.hero';
type Named = [string, string][];

const pickOne = <T>(from: readonly T[]): T => from[Math.floor(Math.random() * from.length)];

/** The hero's look: what the creator changes, and what is kept between visits. */
export class Creator {
  /** The player has been through it before. */
  made = false;
  private waiting = 0;

  constructor(
    private readonly cast: Cast,
    private readonly wardrobe: Wardrobe,
    private readonly stage: Stage,
    private readonly store: Storage | undefined,
  ) {
    try {
      const saved = JSON.parse(store?.getItem(KEY) ?? 'null') as LookChange | null;
      if (!saved || typeof saved !== 'object') return;
      cast.change(HERO, saved);
      this.made = typeof saved.head === 'string';
    } catch {
      // Unreadable storage: keep the look in the data file.
    }
  }

  build(page: Page, redraw: () => void, done: () => void): void {
    const { cast, stage } = this;
    const look = cast.look(HERO) ?? {};
    page.title('Who are you?', 'None of this changes how you play. You can come back to it from the menu.');
    const heads = cast.choices('head').map((id) => [id, CREATOR.heads[id as keyof typeof CREATOR.heads] ?? id] as const);
    const outfits = cast.choices('outfit').map((id) => [id, CREATOR.outfits[id as keyof typeof CREATOR.outfits] ?? id] as const);
    const near = <T>(close: number, set: (v: T) => void) => (v: T) => {
      stage.close = close;
      set(v);
    };
    page.choice('Face and hair', heads, look.head, near(1, (head) => void this.change({ head })));
    this.colors(page, 'Skin', 'skin', CREATOR.skin as Named, 1);
    this.colors(page, 'Hair colour', 'hair', CREATOR.hair as Named, 1);
    page.choice('Build', CREATOR.builds as [number, string][], look.build ?? 1, near(0, (build) => void this.change({ build })));
    const [low, high] = HEIGHT_RANGE;
    page.range('Height', [low, high, 0.01], look.height ?? 1, near(0, (height) => void this.change({ height })), (v) => `${Math.round(v * 178)} cm`);
    page.choice('Outfit', outfits, look.outfit, near(0, (outfit) => void this.change({ outfit })));
    this.colors(page, 'Main colour', 'top', CREATOR.cloth as Named, 0);
    this.colors(page, 'Second colour', 'plates', CREATOR.cloth as Named, 0);
    this.colors(page, 'Trousers', 'trousers', CREATOR.cloth as Named, 0);
    page.button('Surprise me', () => {
      stage.close = 0;
      void this.change(this.random()).then(redraw);
    });
    page.button('Done', () => {
      this.keep();
      done();
    }, true);
  }

  /** Download what the other choices need, so that turning through them is instant. */
  async prepare(): Promise<void> {
    const look = this.cast.look(HERO);
    for (const head of this.cast.choices('head')) await this.wardrobe.fetch({ ...look, head });
    for (const outfit of this.cast.choices('outfit')) await this.wardrobe.fetch({ ...look, outfit });
  }

  /** Remember this look, and let go of the pictures of all the others. */
  keep(): void {
    this.made = true;
    this.wardrobe.trim();
    const { head, outfit, colors, build, height } = this.cast.look(HERO) ?? {};
    try {
      this.store?.setItem(KEY, JSON.stringify({ head, outfit, colors, build, height }));
    } catch {
      // Storage full or blocked: the look lasts for this visit.
    }
  }

  private colors(page: Page, label: string, zone: string, options: Named, close: number): void {
    const now = this.cast.look(HERO)?.colors?.[zone] ?? '';
    page.swatches(label, options, now, (hex) => {
      this.stage.close = close;
      void this.change({ colors: { ...this.cast.look(HERO)?.colors, [zone]: hex } });
    });
  }

  private random(): LookChange {
    const cloth = CREATOR.cloth.map(([hex]) => hex);
    const colors: Record<string, string> = { ...LOOKS.hero.colors };
    colors.skin = pickOne(CREATOR.skin)[0] as string;
    colors.hair = pickOne(CREATOR.hair)[0] as string;
    for (const zone of ['top', 'plates', 'trousers']) colors[zone] = pickOne(cloth) as string;
    return {
      head: pickOne(this.cast.choices('head')),
      outfit: pickOne(this.cast.choices('outfit')),
      build: pickOne(CREATOR.builds)[0] as number,
      height: HEIGHT_RANGE[0] + Math.random() * (HEIGHT_RANGE[1] - HEIGHT_RANGE[0]),
      colors,
    };
  }

  /** The pictures first, or the new parts would show up unpainted. Only the latest wish counts. */
  private async change(change: LookChange): Promise<void> {
    const turn = ++this.waiting;
    try {
      await this.wardrobe.fetch({ ...this.cast.look(HERO), ...change });
    } catch (error) {
      console.warn(error);
      return;
    }
    if (turn === this.waiting) this.cast.change(HERO, change);
  }
}

import { LAB, STORY, TREE_IDS, type LabDef, type TreeId } from '../data';

const KEY = 'grab-and-launch.profile';

interface Saved {
  fragments: number;
  levels: Record<string, number>;
  runs: number;
  captures: number;
  escapes: number;
  /** Wake-up scenes seen so far. */
  scenes: number;
  /** Things that have happened to the player before, and so can be seen coming. */
  known: string[];
  /** The powers chosen last. */
  tree: TreeId;
}

const FRESH: Saved = { fragments: 0, levels: {}, runs: 0, captures: 0, escapes: 0, scenes: 0, known: [], tree: 'gravity' };

/** What is left when the day starts over: fragments, what they bought, and memories. */
export class Profile {
  private data: Saved;
  private readonly memories: Set<string>;

  /** Without storage it lasts as long as the page. */
  constructor(private readonly store?: Storage) {
    this.data = { ...FRESH, levels: {}, ...read(store) };
    this.memories = new Set(this.data.known);
  }

  get fragments(): number {
    return this.data.fragments;
  }

  get runs(): number {
    return this.data.runs;
  }

  get captures(): number {
    return this.data.captures;
  }

  get escapes(): number {
    return this.data.escapes;
  }

  get tree(): TreeId {
    return this.data.tree;
  }

  set tree(tree: TreeId) {
    this.data.tree = tree;
    this.save();
  }

  level(id: string): number {
    return this.data.levels[id] ?? 0;
  }

  /** Price of the next level, or null when there is none. */
  cost(item: LabDef): number | null {
    return item.costs[this.level(item.id)] ?? null;
  }

  canBuy(item: LabDef): boolean {
    const cost = this.cost(item);
    return cost !== null && cost <= this.fragments;
  }

  buy(item: LabDef): boolean {
    const cost = this.cost(item);
    if (cost === null || cost > this.fragments) return false;
    this.data.fragments -= cost;
    this.data.levels[item.id] = this.level(item.id) + 1;
    this.save();
    return true;
  }

  /** Modifiers that can turn up in a pick. */
  unlocked(volume: number | undefined): boolean {
    return volume === undefined || this.level(`volume${volume}`) > 0;
  }

  earn(fragments: number): void {
    this.data.fragments += fragments;
    this.save();
  }

  finish(escaped: boolean): void {
    this.data.runs++;
    if (escaped) this.data.escapes++;
    else this.data.captures++;
    this.save();
  }

  knows(key: string): boolean {
    return this.memories.has(key);
  }

  learn(key: string): void {
    if (this.memories.has(key)) return;
    this.memories.add(key);
    this.data.known = [...this.memories];
    this.save();
  }

  /** The lines for this awakening: the next piece of the story, or a short one once it has all been told. */
  get scene(): string[] {
    const n = this.data.scenes;
    return STORY.wakes[n] ?? STORY.again[n % STORY.again.length];
  }

  sceneSeen(): void {
    this.data.scenes++;
    this.save();
  }

  erase(): void {
    this.data = { ...FRESH, levels: {} };
    this.memories.clear();
    this.save();
  }

  private save(): void {
    try {
      this.store?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Storage full or blocked: progress lasts for this visit.
    }
  }
}

/** Only what is well formed: a damaged save should not stop the game. */
function read(store: Storage | undefined): Partial<Saved> {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw || typeof raw !== 'object') return {};
    const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    const levels: Record<string, number> = {};
    for (const { id, costs } of LAB) levels[id] = Math.min(costs.length, count(raw.levels?.[id]));
    return {
      fragments: count(raw.fragments),
      levels,
      runs: count(raw.runs),
      captures: count(raw.captures),
      escapes: count(raw.escapes),
      scenes: count(raw.scenes),
      known: Array.isArray(raw.known) ? raw.known.filter((k) => typeof k === 'string') : [],
      tree: TREE_IDS.find((t) => t === raw.tree) ?? 'gravity',
    };
  } catch {
    return {};
  }
}

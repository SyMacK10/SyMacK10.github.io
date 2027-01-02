import type { Game } from '../Game';
import { PLACES } from '../city/places';
import { DISTRICTS, LAB, TREE_IDS, TREES, type ModifierDef, type TreeId } from '../data';
import { MENU_PROMPTS } from '../input/bindings';
import type { Day, Outcome } from '../run/Day';
import { el, setText } from './dom';

const TITLES: Record<Outcome, string> = { captured: 'Captured', escaped: 'You made it out' };

/** An element without an id, for anything there is more than one of. */
function node(tag: string, text = ''): HTMLElement {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}

/** Everything that fills the screen during a run: waking up, picks, a new power, the result and the lab. */
export class RunScreens {
  private readonly wake: HTMLDivElement;
  private readonly lids: HTMLDivElement;
  private readonly caption: HTMLDivElement;
  private readonly skip: HTMLDivElement;
  private readonly pick: HTMLDivElement;
  private readonly cards: HTMLDivElement;
  private readonly pickHint: HTMLDivElement;
  private readonly tree: HTMLDivElement;
  private readonly trees: HTMLElement[];
  private readonly treeHint: HTMLDivElement;
  private readonly tier: HTMLDivElement;
  private readonly tierBody: HTMLDivElement;
  private readonly tierHint: HTMLDivElement;
  private readonly over: HTMLDivElement;
  private readonly overTitle: HTMLHeadingElement;
  private readonly overStory: HTMLDivElement;
  private readonly overFacts: HTMLDListElement;
  private readonly overHint: HTMLDivElement;
  private readonly lab: HTMLDivElement;
  private readonly fragments: HTMLDivElement;
  private readonly rows: HTMLElement[];
  private readonly labHint: HTMLDivElement;
  /** What the cards, the tier screen or the result were last filled in for. */
  private shown: unknown = null;

  constructor(
    root: HTMLElement,
    private readonly game: Game,
  ) {
    this.wake = el('div', 'wake', root);
    this.lids = el('div', 'lids', this.wake);
    this.caption = el('div', 'caption', this.wake);
    this.skip = el('div', 'skip', this.wake);

    this.pick = el('div', 'pick', root);
    this.pick.append(node('h2', 'Take one'));
    this.cards = el('div', 'cards', this.pick);
    this.pickHint = el('div', 'pick-hint', this.pick);

    this.tree = el('div', 'tree', root);
    this.tree.append(node('h2', 'What is it this time?'));
    const row = el('div', 'trees', this.tree);
    this.trees = TREE_IDS.map(treeCard);
    row.append(...this.trees);
    this.treeHint = el('div', 'tree-hint', this.tree);

    this.tier = el('div', 'tier', root);
    this.tierBody = el('div', 'tier-body', this.tier);
    this.tierHint = el('div', 'tier-hint', this.tier);

    this.over = el('div', 'over', root);
    this.overTitle = el('h2', 'over-title', this.over);
    this.overStory = el('div', 'over-story', this.over);
    this.overFacts = el('dl', 'over-facts', this.over);
    this.overHint = el('div', 'over-hint', this.over);

    this.lab = el('div', 'lab', root);
    this.lab.append(node('h2', 'What you keep'));
    this.fragments = el('div', 'fragments', this.lab);
    const list = el('div', 'lab-list', this.lab);
    this.rows = LAB.map((item) => {
      const row = node('div');
      row.append(node('b', item.name), node('span', item.text), node('i'), node('em'));
      list.append(row);
      return row;
    });
    const start = node('div');
    start.className = 'start';
    start.append(node('b', 'Wake up'), node('span', 'Start the day over'));
    list.append(start);
    this.rows.push(start);
    this.labHint = el('div', 'lab-hint', this.lab);
  }

  update(): void {
    const { day: run, input } = this.game;
    for (const [screen, phase] of [
      [this.pick, 'pick'], [this.tree, 'tree'], [this.tier, 'tier'], [this.over, 'over'], [this.lab, 'lab'],
    ] as const) {
      screen.hidden = run?.phase !== phase;
    }
    const scene = run?.prologue ?? run?.wake ?? null;
    this.wake.hidden = !scene;
    this.wake.dataset.letterbox = String(run?.phase === 'wake');
    if (scene) {
      setText(this.caption, scene.caption.text);
      this.caption.style.opacity = String(scene.caption.alpha);
      this.lids.style.opacity = String(scene.dark);
    }
    if (!run) return;
    const hints = MENU_PROMPTS[input.device];
    setText(this.skip, run.phase === 'wake' ? hints.skip : '');
    switch (run.phase) {
      case 'tree':
        this.trees.forEach((c, i) => c.toggleAttribute('data-on', i === run.trees.at));
        setText(this.treeHint, hints.pick);
        break;
      case 'pick':
        this.fill(run.menu.options, () => this.cards.replaceChildren(...run.menu.options.map(card)));
        [...this.cards.children].forEach((c, i) => c.toggleAttribute('data-on', i === run.menu.highlight));
        setText(this.pickHint, run.menu.rerolls > 0 ? `${hints.pick}. ${hints.reroll} (${run.menu.rerolls} left)` : hints.pick);
        break;
      case 'tier': {
        const { run: across, escape } = this.game;
        if (escape) {
          this.fill(escape, () => this.tierBody.replaceChildren(node('small', escape.where.name), node('h2', 'You are through'), ...escape.ending.map((line) => node('p', line))));
          setText(this.tierHint, `Next: ${PLACES[escape.where.next ?? '']?.name}. ${hints.next}`);
        }
        if (!across) break;
        const { reward } = across;
        this.fill(reward.power, () => {
          this.tierBody.replaceChildren(
            node('small', `New power, tier ${this.game.tier} of 4`),
            node('h2', reward.power.name),
            node('p', reward.power.text),
            ...reward.log.map((line) => node('blockquote', line)),
          );
        });
        const next = DISTRICTS[across.district + 1]?.name ?? '';
        setText(this.tierHint, `Next: ${next.replace(/^The /, 'the ')}. ${hints.next}`);
        break;
      }
      case 'over':
        this.fill(run, () => this.showResult(run));
        setText(this.overHint, hints.again);
        break;
      case 'lab':
        this.showLab(run);
        setText(this.labHint, hints.lab);
    }
  }

  private fill(subject: unknown, build: () => void): void {
    if (this.shown === subject) return;
    this.shown = subject;
    build();
  }

  private showResult(run: Day): void {
    const { outcome } = run;
    if (!outcome) return;
    this.over.dataset.outcome = outcome;
    this.overTitle.textContent = TITLES[outcome];
    this.overStory.replaceChildren(...(outcome === 'escaped' ? run.ending : []).map((line) => node('p', line)));
    const { time, kills, heat, fragments } = run.stats;
    const facts = [
      ['Time', `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`],
      ['Takedowns', String(kills)],
      ['Heat', String(Math.floor(heat))],
      ['Reached', run.place],
      ['Fragments', `+${fragments}`],
      ['Picks', this.game.modifiers.list.map((m) => m.name).join(', ') || 'None'],
    ];
    this.overFacts.replaceChildren(...facts.flatMap(([k, v]) => [node('dt', k), node('dd', v)]));
  }

  private showLab(run: Day): void {
    const { profile } = this.game;
    setText(this.fragments, `${profile.fragments} fragments`);
    this.rows.forEach((row, i) => {
      const on = i === run.lab.highlight;
      if (on && !row.hasAttribute('data-on')) row.scrollIntoView({ block: 'nearest' });
      row.toggleAttribute('data-on', on);
      const item = run.lab.items[i];
      if (!item) return;
      const cost = profile.cost(item);
      const level = profile.level(item.id);
      setText(row.children[2] as HTMLElement, item.costs.length > 1 ? `${level} of ${item.costs.length}` : '');
      setText(row.children[3] as HTMLElement, cost === null ? 'Owned' : String(cost));
      row.dataset.state = cost === null ? 'owned' : profile.canBuy(item) ? 'open' : 'dear';
    });
  }
}

/** One of the trees, with everything it will ever do. */
function treeCard(id: TreeId): HTMLElement {
  const { name, verb, text, tiers } = TREES[id];
  const c = node('section');
  c.dataset.tree = id;
  const list = node('ol');
  list.append(...tiers.map((t) => node('li', t.name)));
  c.append(node('small', verb), node('h3', name), node('p', text), list);
  return c;
}

function card(m: ModifierDef): HTMLElement {
  const c = node('section');
  c.dataset.tree = m.tree;
  c.append(node('small', m.tree === 'shared' ? 'Any power' : TREES[m.tree].name), node('h3', m.name), node('p', m.text));
  return c;
}

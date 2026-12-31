import type { Game } from '../Game';
import type { Outcome } from '../run/Run';
import { MENU_PROMPTS } from '../input/bindings';
import { el, setText } from './dom';

const TITLES: Record<Outcome, string> = { captured: 'Captured', cleared: 'District 1 cleared' };
const TREES = { gravity: 'Gravity', shared: 'Any power' };

/** The two full-screen states of a run: choosing a modifier, and the result. */
export class RunScreens {
  private readonly pick: HTMLDivElement;
  private readonly cards: HTMLDivElement;
  private readonly pickHint: HTMLDivElement;
  private readonly over: HTMLDivElement;
  private readonly overTitle: HTMLHeadingElement;
  private readonly overFacts: HTMLDListElement;
  private readonly overHint: HTMLDivElement;
  private shown: unknown = null;

  constructor(
    root: HTMLElement,
    private readonly game: Game,
  ) {
    this.pick = el('div', 'pick', root);
    const title = document.createElement('h2');
    title.textContent = 'Take one';
    this.pick.append(title);
    this.cards = el('div', 'cards', this.pick);
    this.pickHint = el('div', 'pick-hint', this.pick);

    this.over = el('div', 'over', root);
    this.overTitle = el('h2', 'over-title', this.over);
    this.overFacts = el('dl', 'over-facts', this.over);
    this.overHint = el('div', 'over-hint', this.over);
  }

  update(): void {
    const { run, input, modifiers } = this.game;
    this.pick.hidden = run?.phase !== 'pick';
    this.over.hidden = run?.phase !== 'over';
    if (!run) return;
    if (run.phase === 'pick') {
      if (this.shown !== run.menu.options) {
        this.shown = run.menu.options;
        this.cards.replaceChildren(
          ...run.menu.options.map((m) => {
            const card = document.createElement('section');
            card.dataset.tree = m.tree;
            for (const [tag, text] of [['small', TREES[m.tree]], ['h3', m.name], ['p', m.text]]) {
              const node = document.createElement(tag);
              node.textContent = text;
              card.append(node);
            }
            return card;
          }),
        );
      }
      [...this.cards.children].forEach((card, i) => card.toggleAttribute('data-on', i === run.menu.highlight));
      setText(this.pickHint, MENU_PROMPTS[input.device].pick);
    } else if (run.phase === 'over' && run.outcome) {
      setText(this.overHint, MENU_PROMPTS[input.device].again);
      if (this.shown === run) return;
      this.shown = run;
      this.over.dataset.outcome = run.outcome;
      this.overTitle.textContent = TITLES[run.outcome];
      const { time, kills, heat } = run.stats;
      const facts = [
        ['Time', `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`],
        ['Takedowns', String(kills)],
        ['Heat', String(Math.floor(heat))],
        ['Reached', run.segment.block.name],
        ['Picks', modifiers.list.map((m) => m.name).join(', ') || 'None'],
      ];
      this.overFacts.replaceChildren(
        ...facts.flatMap(([k, v]) => {
          const dt = document.createElement('dt');
          dt.textContent = k;
          const dd = document.createElement('dd');
          dd.textContent = v;
          return [dt, dd];
        }),
      );
    }
  }
}

import type { Options } from '../bench/benchmark';
import { findings, LEVEL_NAMES, ledgerEntry, priceTable, speedTable, type Machine, type Reading, type Table } from '../bench/report';

/** Thrown to end a benchmark early. Its message is shown, if it has one. */
class Stopped extends Error {}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}

/** Has the screen to itself while a benchmark runs, and shows what came out. */
export class BenchmarkPanel {
  private busy = false;
  private onKey: ((e: KeyboardEvent) => void) | null = null;

  constructor(
    private readonly parent: HTMLElement,
    /** Everything that is needed, from setting up to cleaning up. */
    private readonly run: (options: Options) => Promise<{ readings: Reading[]; machine: Machine }>,
  ) {}

  get open(): boolean {
    return this.parent.dataset.bench !== undefined;
  }

  async start(): Promise<void> {
    if (this.busy || this.open) return;
    this.busy = true;
    this.parent.dataset.bench = '';
    const root = el('section', '', this.parent);
    root.id = 'bench';
    root.tabIndex = -1;
    let close = () => this.close(root);
    let stopped: Stopped | null = null;
    this.onKey = (e) => {
      // Nothing here is meant for the game.
      e.stopPropagation();
      if (e.code === 'Escape') close();
    };
    window.addEventListener('keydown', this.onKey, true);
    const onHide = () => {
      if (document.hidden) stopped = new Stopped('Stopped, because the page was out of sight. Keep it in front while it measures.');
    };
    document.addEventListener('visibilitychange', onHide);

    el('h2', 'Measuring speed', root);
    const status = el('p', 'Getting ready', root);
    const bar = el('progress', '', root);
    close = () => void (stopped = new Stopped());
    this.button('Stop', () => close(), root);
    root.focus();

    const check = () => {
      if (stopped) throw stopped;
    };
    try {
      const result = await this.run({
        onPart: (done, total, view, level) => {
          check();
          status.textContent = `${view.name}, ${LEVEL_NAMES[level].toLowerCase()} quality: ${done + 1} of ${total}`;
          bar.max = total;
          bar.value = done;
        },
        onFrame: check,
      });
      close = () => this.close(root);
      this.show(root, result.readings, result.machine, () => close());
    } catch (error) {
      close = () => this.close(root);
      if (error instanceof Stopped && !error.message) close();
      else {
        if (!(error instanceof Stopped)) console.error(error);
        root.replaceChildren();
        el('h2', 'No result', root);
        el('p', error instanceof Error ? error.message : String(error), root);
        this.button('Close', () => close(), root).focus();
      }
    } finally {
      document.removeEventListener('visibilitychange', onHide);
      this.busy = false;
    }
  }

  private close(root: HTMLElement): void {
    root.remove();
    if (this.onKey) window.removeEventListener('keydown', this.onKey, true);
    delete this.parent.dataset.bench;
  }

  private show(root: HTMLElement, readings: Reading[], machine: Machine, close: () => void): void {
    root.replaceChildren();
    el('h2', 'Speed', root);
    el('p', `${machine.card}, ${machine.browser}, ${machine.width} × ${machine.height}. 60 fps leaves 16.7 ms for a frame.`, root);
    const list = el('ul', '', root);
    for (const line of findings(readings, machine)) el('li', line, list);
    this.table(root, 'Times in ms', speedTable(readings));
    this.table(root, 'What each effect adds in the load test on high, in ms', priceTable(readings));
    const actions = el('footer', '', root);
    const copy = this.button('Copy for the ledger', async () => {
      const text = ledgerEntry(readings, machine, new Date().toLocaleDateString('sv'));
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'Copied';
      } catch {
        // Not allowed everywhere. Then it is there to be copied by hand.
        const box = root.querySelector('textarea') ?? el('textarea', '', root);
        box.value = text;
        box.readOnly = true;
        box.select();
        copy.textContent = 'Select the text below and copy it';
      }
    }, actions);
    this.button('Close', close, actions);
    copy.focus();
  }

  private table(root: HTMLElement, title: string, { head, rows }: Table): void {
    const table = el('table', '', root);
    el('caption', title, table);
    const top = el('tr', '', el('thead', '', table));
    for (const text of head) el('th', text, top).scope = 'col';
    const body = el('tbody', '', table);
    for (const row of rows) {
      const tr = el('tr', '', body);
      for (const text of row) el('td', text, tr);
    }
  }

  private button(text: string, onClick: () => void, parent: HTMLElement): HTMLButtonElement {
    const button = el('button', text, parent);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  }
}

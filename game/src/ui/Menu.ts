import type { InputManager } from '../input/InputManager';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** Seconds until a held direction repeats, and between repeats. */
const REPEAT = [0.38, 0.13];
const STICK = 0.55;

const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** What left and right do to a control, for those that hold a value. */
const steps = new WeakMap<Element, (by: number) => void>();

function make<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

/** One screenful of controls, filled in from top to bottom. */
export class Page {
  constructor(readonly root: HTMLElement) {}

  title(text: string, under = ''): void {
    make('h1', this.root, text);
    if (under) make('p', this.root, under, 'under');
  }

  text(text: string, className = ''): HTMLElement {
    return make('p', this.root, text, className);
  }

  button(text: string, act: () => void, main = false): HTMLButtonElement {
    const b = make('button', this.root, text, main ? 'main' : '');
    b.type = 'button';
    b.addEventListener('click', act);
    return b;
  }

  /** Rows of two columns that cannot be changed. */
  facts(rows: [string, string][]): void {
    const list = make('dl', this.root);
    for (const [k, v] of rows) {
      make('dt', list, k);
      make('dd', list, v);
    }
  }

  range(label: string, [min, max, step]: readonly [number, number, number], value: number, set: (v: number) => void, show = percent): void {
    const row = make('label', this.root, '', 'row');
    make('span', row, label);
    const input = make('input', row);
    Object.assign(input, { type: 'range', min, max, step });
    input.value = String(value);
    const shown = make('output', row, show(value));
    input.addEventListener('input', () => {
      shown.textContent = show(input.valueAsNumber);
      set(input.valueAsNumber);
    });
    // A tenth of the way at a time, whatever the finest step is.
    const stride = Math.max(step, Math.round((max - min) / 20 / step) * step);
    steps.set(input, (by) => {
      input.value = String(input.valueAsNumber + by * stride);
      input.dispatchEvent(new Event('input'));
    });
  }

  /** One of several, turned through with left and right. */
  choice<T>(label: string, options: readonly (readonly [T, string])[], value: T, set: (v: T) => void): void {
    const row = make('div', this.root, '', 'row');
    make('span', row, label);
    const box = make('div', row, '', 'choice');
    Object.assign(box, { tabIndex: 0, role: 'spinbutton', ariaLabel: label });
    let at = Math.max(0, options.findIndex(([v]) => v === value));
    const less = make('button', box, '‹');
    const shown = make('output', box);
    const more = make('button', box, '›');
    const show = () => {
      shown.textContent = options[at][1];
      box.ariaValueText = options[at][1];
    };
    const turn = (by: number) => {
      at = (at + by + options.length) % options.length;
      show();
      set(options[at][0]);
    };
    for (const [b, by] of [[less, -1], [more, 1]] as const) {
      Object.assign(b, { type: 'button', tabIndex: -1, ariaHidden: 'true' });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        turn(by);
        box.focus();
      });
    }
    box.addEventListener('click', () => turn(1));
    show();
    steps.set(box, turn);
  }

  toggle(label: string, value: boolean, set: (v: boolean) => void): void {
    this.choice(label, [[false, 'Off'], [true, 'On']], value, set);
  }

  swatches(label: string, colors: readonly (readonly [hex: string, name: string])[], value: string, set: (hex: string) => void): void {
    const row = make('div', this.root, '', 'row');
    make('span', row, label);
    const box = make('div', row, '', 'swatches');
    Object.assign(box, { role: 'group', ariaLabel: label });
    const all = colors.map(([hex, name]) => {
      const b = make('button', box);
      Object.assign(b, { type: 'button', ariaLabel: name, title: name, ariaPressed: String(hex === value) });
      b.style.background = hex;
      b.addEventListener('click', () => {
        for (const other of all) other.ariaPressed = String(other === b);
        set(hex);
      });
      return b;
    });
  }
}

export const percent = (v: number): string => `${Math.round(v * 100)}%`;

type Build = (page: Page) => void;

interface Entry {
  name: string;
  build: Build;
  /** Where the focus was when another page was put on top. */
  focus: number;
}

/** A stack of pages worked with the mouse, the keyboard or a controller. */
export class Menu {
  readonly root: HTMLElement;
  /** A control was moved to, or used. */
  onSound: ((what: 'move' | 'press' | 'back') => void) | undefined;
  onPage: ((name: string | null) => void) | undefined;
  private readonly stack: Entry[] = [];
  private held: Direction | null = null;
  private repeat = 0;

  constructor(parent: HTMLElement) {
    this.root = make('section', parent);
    this.root.id = 'menu';
    this.root.hidden = true;
    window.addEventListener('keydown', (e) => {
      const way = ARROWS[e.key];
      if (!way || !this.page || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && !this.root.contains(e.target) && e.target !== document.body && e.target.tagName !== 'CANVAS') return;
      e.preventDefault();
      this.move(way);
    });
    this.root.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('button, .choice')) this.onSound?.('press');
    });
  }

  get page(): string | null {
    return this.stack.at(-1)?.name ?? null;
  }

  /** Whether a page is open, on top or not. */
  has(name: string): boolean {
    return this.stack.some((e) => e.name === name);
  }

  open(name: string, build: Build): void {
    const below = this.stack.at(-1);
    if (below) below.focus = this.controls().indexOf(document.activeElement as HTMLElement);
    this.stack.push({ name, build, focus: 0 });
    this.render();
  }

  /** The page below, if there is one. */
  back(): boolean {
    if (this.stack.length < 2) return false;
    this.stack.pop();
    this.onSound?.('back');
    this.render();
    return true;
  }

  /** Build the page anew, with the values as they are now. */
  refresh(): void {
    const top = this.stack.at(-1);
    if (top) top.focus = this.controls().indexOf(document.activeElement as HTMLElement);
    this.render();
  }

  close(): void {
    this.stack.length = 0;
    this.render();
  }

  /** Controllers only: a browser handles the rest by itself. True when the way back was asked for. */
  update(dt: number, input: InputManager): boolean {
    if (!this.page || input.device !== 'gamepad') {
      this.held = null;
      return false;
    }
    const way = direction(input);
    this.repeat -= dt;
    if (way !== this.held || (way && this.repeat <= 0)) {
      this.repeat = way === this.held ? REPEAT[1] : REPEAT[0];
      this.held = way;
      if (way) this.move(way);
    }
    if (input.pressed('confirm')) {
      const on = document.activeElement;
      if (on instanceof HTMLElement && this.root.contains(on)) on.click();
      else this.controls()[0]?.focus();
    }
    return input.pressed('dodge');
  }

  private render(): void {
    const top = this.stack.at(-1);
    this.root.hidden = !top;
    this.root.replaceChildren();
    this.root.dataset.page = top?.name ?? '';
    if (top) {
      const body = make('div', this.root, '', 'page');
      top.build(new Page(body));
      this.controls()[Math.max(0, top.focus)]?.focus({ preventScroll: top.focus <= 0 });
    } else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.onPage?.(top?.name ?? null);
  }

  private controls(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('button:not([tabindex="-1"]), input, [tabindex="0"]')];
  }

  /** Change a value, or go to the nearest control that way. */
  private move(way: Direction): void {
    const all = this.controls();
    const now = document.activeElement as HTMLElement | null;
    if (!now || !all.includes(now)) {
      all[0]?.focus();
      return;
    }
    const sideways = way === 'left' || way === 'right';
    const step = steps.get(now);
    if (sideways && step) {
      step(way === 'left' ? -1 : 1);
      this.onSound?.('move');
      return;
    }
    const next = nearest(now, all, way);
    if (!next) return;
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
    this.onSound?.('move');
  }
}

function direction(input: InputManager): Direction | null {
  const { x, y } = input.move;
  if (input.isHeld('menuUp') || (y > STICK && y >= Math.abs(x))) return 'up';
  if (input.isHeld('menuDown') || (y < -STICK && -y >= Math.abs(x))) return 'down';
  if (input.isHeld('menuLeft') || x < -STICK) return 'left';
  if (input.isHeld('menuRight') || x > STICK) return 'right';
  return null;
}

function nearest(from: HTMLElement, all: HTMLElement[], way: Direction): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const upright = way === 'up' || way === 'down';
  const sign = way === 'up' || way === 'left' ? -1 : 1;
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const other of all) {
    if (other === from) continue;
    const b = other.getBoundingClientRect();
    const dx = b.x + b.width / 2 - (a.x + a.width / 2);
    const dy = b.y + b.height / 2 - (a.y + a.height / 2);
    const along = (upright ? dy : dx) * sign;
    const across = Math.abs(upright ? dx : dy);
    if (along < 4 || (!upright && across > a.height)) continue;
    // Rows first; within a row, whatever is closest.
    const far = upright ? along * 6 + across : along;
    if (far < least) [best, least] = [other, far];
  }
  return best;
}

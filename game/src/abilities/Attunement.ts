import type { Element } from '../combat/Ground';

export const ELEMENTS: readonly Element[] = ['fire', 'water', 'storm'];

/** Which element the hands are full of. */
export class Attunement {
  now: Element = 'fire';
  /** Those that can be used yet. */
  known = 1;

  get next(): Element {
    return ELEMENTS[(ELEMENTS.indexOf(this.now) + 1) % this.known];
  }

  turn(): void {
    this.now = this.next;
  }

  choose(i: number): void {
    if (i < this.known) this.now = ELEMENTS[i];
  }

  learn(count: number): void {
    this.known = Math.min(ELEMENTS.length, Math.max(1, count));
    if (ELEMENTS.indexOf(this.now) >= this.known) this.now = 'fire';
  }
}

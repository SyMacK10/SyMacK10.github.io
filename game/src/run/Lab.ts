import { LAB } from '../data';
import type { InputManager } from '../input/InputManager';
import { Cursor } from './Cursor';
import type { Profile } from './Profile';

/** Between runs: fragments buy lasting changes. The last row starts the next day. */
export class Lab {
  readonly items = LAB;
  private readonly cursor = new Cursor('y');

  constructor(private readonly profile: Profile) {}

  get highlight(): number {
    return this.cursor.at;
  }

  get onStart(): boolean {
    return this.highlight === this.items.length;
  }

  open(): void {
    const first = this.items.findIndex((item) => this.profile.canBuy(item));
    this.cursor.open(this.items.length + 1, first < 0 ? this.items.length : first);
  }

  /** True when the player is ready to go again. */
  update(dt: number, input: InputManager): boolean {
    const chosen = this.cursor.update(dt, input);
    if (!this.cursor.waiting && input.pressed('reroll')) return true;
    if (!chosen) return false;
    if (this.onStart) return true;
    this.profile.buy(this.items[this.highlight]);
    return false;
  }
}

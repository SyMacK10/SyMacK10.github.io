import type { ModifierDef } from '../data';
import type { InputManager } from '../input/InputManager';
import { Cursor } from './Cursor';

/** The cards on offer. */
export class PickMenu {
  options: ModifierDef[] = [];
  rerolls = 0;
  private readonly cursor = new Cursor('x');

  get highlight(): number {
    return this.cursor.at;
  }

  open(options: ModifierDef[]): void {
    this.options = options;
    this.cursor.open(options.length, Math.floor((options.length - 1) / 2));
  }

  /** The chosen option once there is one, or a wish for other cards. */
  update(dt: number, input: InputManager): ModifierDef | 'reroll' | null {
    const chosen = this.cursor.update(dt, input);
    if (this.rerolls > 0 && !this.cursor.waiting && input.pressed('reroll')) {
      this.rerolls--;
      return 'reroll';
    }
    return chosen ? (this.options[this.highlight] ?? null) : null;
  }
}

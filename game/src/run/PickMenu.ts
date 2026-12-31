import type { ModifierDef } from '../data';
import type { InputManager } from '../input/InputManager';
import type { ButtonAction } from '../input/bindings';

/** The trigger may still be down from the fight: ignore presses this soon. */
const GUARD = 0.45;
/** Mouse travel, in radians of look, that moves the highlight by one card. */
const MOUSE_STEP = 0.22;
const STICK_ON = 0.6;
const STICK_OFF = 0.35;
const DIRECT: ButtonAction[] = ['choose1', 'choose2', 'choose3'];

/** Three cards, worked by mouse, keys or controller without letting go of the mouse pointer. */
export class PickMenu {
  options: ModifierDef[] = [];
  highlight = 0;
  private guard = 0;
  private travel = 0;
  private stickUsed = false;

  open(options: ModifierDef[]): void {
    this.options = options;
    this.highlight = Math.floor(options.length / 2);
    this.guard = GUARD;
    this.travel = 0;
    this.stickUsed = false;
  }

  /** The chosen option, once one is chosen. */
  update(dt: number, input: InputManager): ModifierDef | null {
    this.guard -= dt;
    this.move(this.steps(input));
    if (this.guard > 0) return null;
    const direct = DIRECT.findIndex((action) => input.pressed(action));
    if (direct >= 0 && direct < this.options.length) this.highlight = direct;
    else if (!input.pressed('confirm')) return null;
    return this.options[this.highlight] ?? null;
  }

  private move(by: number): void {
    this.highlight = Math.min(this.options.length - 1, Math.max(0, this.highlight + by));
  }

  private steps(input: InputManager): number {
    let by = Number(input.pressed('menuRight')) - Number(input.pressed('menuLeft'));
    if (input.device === 'keyboardMouse') {
      this.travel += input.look.x;
      if (Math.abs(this.travel) > MOUSE_STEP) {
        by += Math.sign(this.travel);
        this.travel = 0;
      }
      return by;
    }
    const x = input.move.x;
    if (Math.abs(x) < STICK_OFF) this.stickUsed = false;
    else if (Math.abs(x) > STICK_ON && !this.stickUsed) {
      this.stickUsed = true;
      by += Math.sign(x);
    }
    return by;
  }
}

import type { InputManager } from '../input/InputManager';
import type { ButtonAction } from '../input/bindings';

/** The trigger may still be down from the fight: ignore presses this soon. */
const GUARD = 0.45;
/** Mouse travel, in radians of look, that moves the highlight by one. */
const MOUSE_STEP = { x: 0.22, y: 0.09 };
const STICK_ON = 0.6;
const STICK_OFF = 0.35;
const DIRECT: ButtonAction[] = ['choose1', 'choose2', 'choose3', 'choose4'];

/** A highlight in a row or a list, moved by mouse, keys or controller without letting go of the mouse pointer. */
export class Cursor {
  at = 0;
  count = 0;
  private guard = 0;
  private travel = 0;
  private stickUsed = false;

  constructor(private readonly axis: 'x' | 'y') {}

  open(count: number, at: number): void {
    this.count = count;
    this.at = at;
    this.guard = GUARD;
    this.travel = 0;
    this.stickUsed = false;
  }

  /** True when the highlighted item is chosen. */
  update(dt: number, input: InputManager): boolean {
    this.guard -= dt;
    this.at = Math.min(this.count - 1, Math.max(0, this.at + this.steps(input)));
    if (this.guard > 0) return false;
    if (this.axis === 'x') {
      const direct = DIRECT.findIndex((action) => input.pressed(action));
      if (direct >= 0 && direct < this.count) {
        this.at = direct;
        return true;
      }
    }
    return input.pressed('confirm');
  }

  get waiting(): boolean {
    return this.guard > 0;
  }

  private steps(input: InputManager): number {
    const { axis } = this;
    let by = axis === 'x'
      ? Number(input.pressed('menuRight')) - Number(input.pressed('menuLeft'))
      : Number(input.pressed('menuDown')) - Number(input.pressed('menuUp'));
    if (input.device === 'keyboardMouse') {
      this.travel += axis === 'x' ? input.look.x : -input.look.y;
      if (Math.abs(this.travel) > MOUSE_STEP[axis]) {
        by += Math.sign(this.travel);
        this.travel = 0;
      }
      return by;
    }
    const push = axis === 'x' ? input.move.x : -input.move.y;
    if (Math.abs(push) < STICK_OFF) this.stickUsed = false;
    else if (Math.abs(push) > STICK_ON && !this.stickUsed) {
      this.stickUsed = true;
      by += Math.sign(push);
    }
    return by;
  }
}

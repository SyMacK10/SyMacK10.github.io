import { BUTTON_ACTIONS, KEYBOARD_MOUSE, type ButtonAction } from './bindings';
import type { DeviceSample, InputDevice } from './InputManager';

export class KeyboardMouseDevice implements InputDevice {
  readonly id = 'keyboardMouse' as const;

  private readonly down = new Set<string>();
  /** Pressed since the last sample, so a tap shorter than one frame still registers. */
  private readonly tapped = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private touched = false;

  constructor(
    surface: HTMLElement,
    private readonly sensitivity: () => number = () => 1,
  ) {
    window.addEventListener('keydown', (e) => {
      if ((e.target instanceof HTMLInputElement && e.code !== 'Escape') || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) e.preventDefault();
      if (!e.repeat) this.press(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    // Only presses on the game surface count; clicks on panels and overlays do not.
    surface.addEventListener('mousedown', (e) => {
      // The middle button would start scrolling the page.
      if (e.button === 1) e.preventDefault();
      this.press(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('mousemove', (e) => {
      if (e.movementX === 0 && e.movementY === 0) return;
      this.lookX += e.movementX;
      this.lookY += e.movementY;
      this.touched = true;
    });
  }

  sample(): DeviceSample {
    const isDown = (code: string) => this.down.has(code) || this.tapped.has(code);
    const held = new Set<ButtonAction>(
      BUTTON_ACTIONS.filter((action) => KEYBOARD_MOUSE.buttons[action].some(isDown)),
    );
    const { forward, back, left, right } = KEYBOARD_MOUSE.move;
    let x = Number(isDown(right)) - Number(isDown(left));
    let y = Number(isDown(forward)) - Number(isDown(back));
    if (x !== 0 && y !== 0) {
      x *= Math.SQRT1_2;
      y *= Math.SQRT1_2;
    }
    const rate = KEYBOARD_MOUSE.sensitivity * this.sensitivity();
    const sample: DeviceSample = {
      held,
      move: { x, y },
      look: { x: this.lookX * rate, y: -this.lookY * rate },
      active: this.touched,
    };
    this.tapped.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.touched = false;
    return sample;
  }

  clear(): void {
    this.down.clear();
    this.tapped.clear();
    this.lookX = 0;
    this.lookY = 0;
  }

  private press(code: string): void {
    this.down.add(code);
    this.tapped.add(code);
    this.touched = true;
  }
}

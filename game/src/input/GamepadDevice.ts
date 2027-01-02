import { BUTTON_ACTIONS, GAMEPAD, type ButtonAction } from './bindings';
import type { Axis2, DeviceSample, InputDevice } from './InputManager';

/** Radial deadzone rescaled so output starts at 0 at its edge, with a response curve. */
export function shapeStick(x: number, y: number, deadzone: number, curve: number): Axis2 {
  const length = Math.hypot(x, y);
  if (length <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (length - deadzone) / (1 - deadzone)) ** curve;
  return { x: (x / length) * scaled, y: (y / length) * scaled };
}

type PadLike = Pick<Gamepad, 'index' | 'axes' | 'connected'> & {
  buttons: readonly Pick<GamepadButton, 'value' | 'pressed'>[];
  vibrationActuator?: Pick<GamepadHapticActuator, 'playEffect'> | null;
};

export class GamepadDevice implements InputDevice {
  readonly id = 'gamepad' as const;
  /** Fired when the controller being played with goes away. */
  onDisconnect: (() => void) | undefined;

  private index: number | null = null;
  private readonly held = new Set<ButtonAction>();

  constructor(
    private readonly sensitivity: () => number,
    private readonly readPads: () => readonly (PadLike | null)[] = () => navigator.getGamepads?.() ?? [],
  ) {}

  sample(dt: number): DeviceSample {
    const pads = this.readPads().filter((p): p is PadLike => !!p && p.connected);
    if (this.index !== null && !pads.some((p) => p.index === this.index)) {
      this.index = null;
      this.held.clear();
      this.onDisconnect?.();
    }
    // With several controllers attached, follow whichever one is being used.
    const active = pads.find((p) => this.isActive(p));
    if (active) this.index = active.index;
    const pad = pads.find((p) => p.index === this.index);
    if (!pad) return { held: this.held, move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, active: false };

    for (const action of BUTTON_ACTIONS) {
      const value = Math.max(0, ...GAMEPAD.buttons[action].map((i) => this.value(pad, i)));
      if (value >= GAMEPAD.pressAt) this.held.add(action);
      else if (value <= GAMEPAD.releaseAt) this.held.delete(action);
    }
    const axis = (i: number) => pad.axes[i] ?? 0;
    const move = shapeStick(axis(GAMEPAD.moveAxes[0]), -axis(GAMEPAD.moveAxes[1]), GAMEPAD.deadzone, 1);
    const look = shapeStick(
      axis(GAMEPAD.lookAxes[0]),
      -axis(GAMEPAD.lookAxes[1]),
      GAMEPAD.deadzone,
      GAMEPAD.lookCurve,
    );
    const rate = this.sensitivity() * dt;
    return {
      held: this.held,
      move,
      look: { x: look.x * GAMEPAD.yawRate * rate, y: look.y * GAMEPAD.pitchRate * rate },
      active: active !== undefined,
    };
  }

  /** Ignored by controllers and browsers that cannot. */
  rumble(slow: number, fast: number, seconds: number): void {
    const pad = this.readPads().find((p) => p?.index === this.index);
    const effect = { duration: seconds * 1000, strongMagnitude: Math.min(1, slow), weakMagnitude: Math.min(1, fast) };
    void pad?.vibrationActuator?.playEffect('dual-rumble', effect)?.catch(() => {});
  }

  clear(): void {
    // Polled every frame: physical state is re-read, so there is nothing stale to drop.
  }

  private value(pad: PadLike, i: number): number {
    const button = pad.buttons[i];
    return button ? Math.max(button.value, button.pressed ? 1 : 0) : 0;
  }

  private isActive(pad: PadLike): boolean {
    const [mx, my] = GAMEPAD.moveAxes;
    const [lx, ly] = GAMEPAD.lookAxes;
    return (
      pad.buttons.some((_, i) => this.value(pad, i) >= GAMEPAD.pressAt) ||
      Math.hypot(pad.axes[mx] ?? 0, pad.axes[my] ?? 0) > GAMEPAD.deadzone * 1.5 ||
      Math.hypot(pad.axes[lx] ?? 0, pad.axes[ly] ?? 0) > GAMEPAD.deadzone * 1.5
    );
  }
}

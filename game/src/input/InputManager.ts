import { BUTTON_ACTIONS, type ButtonAction, type DeviceId } from './bindings';

export interface Axis2 {
  x: number;
  y: number;
}

export interface DeviceSample {
  held: ReadonlySet<ButtonAction>;
  /** x right, y forward, length <= 1. */
  move: Axis2;
  /** Radians to turn this frame: x yaw right, y pitch up. */
  look: Axis2;
  /** True if the player touched this device since the last sample. */
  active: boolean;
}

export interface InputDevice {
  readonly id: DeviceId;
  sample(dt: number): DeviceSample;
  /** Forget held inputs, e.g. on pause or lost focus. */
  clear(): void;
}

/**
 * Merges devices into named actions. Buttons are the union of all devices, so nudging the
 * mouse while holding RT does not drop a held body; movement follows the last device used.
 */
export class InputManager {
  device: DeviceId = 'keyboardMouse';
  readonly move: Axis2 = { x: 0, y: 0 };
  readonly look: Axis2 = { x: 0, y: 0 };
  /** Pushing forward looks down. */
  invertY = false;

  private held = new Set<ButtonAction>();
  private readonly pressedEdges = new Set<ButtonAction>();
  private readonly releasedEdges = new Set<ButtonAction>();

  constructor(private readonly devices: readonly InputDevice[]) {}

  /** Call once per rendered frame. Edges accumulate until `clearEdges`. */
  update(dt: number): void {
    const held = new Set<ButtonAction>();
    const samples = this.devices.map((device) => ({ id: device.id, sample: device.sample(dt) }));
    this.look.x = 0;
    this.look.y = 0;
    for (const { id, sample } of samples) {
      if (sample.active) this.device = id;
      for (const action of sample.held) held.add(action);
      this.look.x += sample.look.x;
      this.look.y += sample.look.y;
    }
    if (this.invertY) this.look.y *= -1;
    const current = samples.find((s) => s.id === this.device);
    this.move.x = current?.sample.move.x ?? 0;
    this.move.y = current?.sample.move.y ?? 0;

    for (const action of BUTTON_ACTIONS) {
      const was = this.held.has(action);
      const is = held.has(action);
      if (is && !was) this.pressedEdges.add(action);
      if (was && !is) this.releasedEdges.add(action);
    }
    this.held = held;
  }

  isHeld(action: ButtonAction): boolean {
    return this.held.has(action);
  }

  pressed(action: ButtonAction): boolean {
    return this.pressedEdges.has(action);
  }

  released(action: ButtonAction): boolean {
    return this.releasedEdges.has(action);
  }

  /** Call after a simulated step has consumed the edges. */
  clearEdges(): void {
    this.pressedEdges.clear();
    this.releasedEdges.clear();
  }

  clearDevices(): void {
    for (const device of this.devices) device.clear();
  }
}

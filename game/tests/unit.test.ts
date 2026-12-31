import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it, vi } from 'vitest';
import { AbilitySlots, type Ability } from '../src/abilities/Ability';
import { followRate, holdVelocity } from '../src/abilities/holdSpring';
import { launchSpeed, solveLaunch } from '../src/abilities/launch';
import { EventBus } from '../src/core/events';
import { angleToBox, rayBox, wrapAngle } from '../src/core/math';
import { TUNING_DEFS, Tuning } from '../src/core/tuning';
import { applyAimAssist } from '../src/input/aimAssist';
import type { ButtonAction } from '../src/input/bindings';
import { GamepadDevice, shapeStick } from '../src/input/GamepadDevice';
import { InputManager } from '../src/input/InputManager';
import { impactDamage } from '../src/physics/impactDamage';
import { FakeDevice } from './harness';

describe('launch', () => {
  const base = {
    from: new Vector3(0, 1, 0),
    target: new Vector3(3, 2, 20),
    weight: 20,
    force: 27,
    gravity: 16,
    swingDirection: new Vector3(1, 0, 0),
    swingBonus: 0.6,
  };
  const fly = (l: ReturnType<typeof solveLaunch>, t: number) =>
    base.from
      .add(l.velocity.scale(t))
      .add(l.curve.scale((t * t) / 2))
      .add(new Vector3(0, (-base.gravity * t * t) / 2, 0));

  it.each([0, 0.5, 1])('lands on the reticle with swing %s', (swingAmount) => {
    const l = solveLaunch({ ...base, swingAmount });
    expect(Vector3.Distance(fly(l, l.duration), base.target)).toBeLessThan(1e-6);
  });

  it('swing adds speed and bows out to the swing side', () => {
    const still = solveLaunch({ ...base, swingAmount: 0 });
    const swung = solveLaunch({ ...base, swingAmount: 1 });
    expect(swung.speed).toBeGreaterThan(still.speed);
    expect(fly(swung, swung.duration / 2).x).toBeGreaterThan(fly(still, still.duration / 2).x + 0.5);
    expect(still.curve.length()).toBe(0);
  });

  it('throws heavier bodies slower', () => {
    expect(launchSpeed(200, 27)).toBeLessThan(launchSpeed(75, 27));
    expect(launchSpeed(75, 27)).toBeLessThan(launchSpeed(20, 27));
  });
});

describe('hold spring', () => {
  const settle = (weight: number, dt: number, seconds: number) => {
    const p = new Vector3(0, 0, 0);
    const v = Vector3.Zero();
    const target = new Vector3(4, 0, 0);
    let peak = 0;
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      holdVelocity(p, v, target, Vector3.ZeroReadOnly, followRate(weight, 11, 1), 1000, dt, v);
      p.addInPlace(v.scale(dt));
      peak = Math.max(peak, p.x);
    }
    return { x: p.x, peak };
  };

  it('arrives without meaningful overshoot', () => {
    const { x, peak } = settle(75, 1 / 60, 3);
    expect(x).toBeCloseTo(4, 2);
    expect(peak).toBeLessThan(4.001);
  });

  it('lags more when heavier, at any frame rate', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
      expect(settle(200, dt, 0.3).x).toBeLessThan(settle(75, dt, 0.3).x);
      expect(settle(75, dt, 0.3).x).toBeLessThan(settle(20, dt, 0.3).x);
    }
  });
});

describe('aim geometry', () => {
  const box = { center: new Vector3(0, 0, 10), rotation: Quaternion.Identity(), half: new Vector3(3, 0.5, 0.5) };
  it('measures from the edge of the box, not its centre', () => {
    const forward = new Vector3(0, 0, 1);
    expect(angleToBox(new Vector3(2.5, 0, 0), forward, box).angle).toBe(0);
    expect(angleToBox(new Vector3(4, 0, 0), forward, box).angle).toBeCloseTo(Math.atan2(1, 9.5), 1);
  });
  it('respects rotation and ignores boxes behind', () => {
    const turned = { ...box, rotation: Quaternion.RotationYawPitchRoll(Math.PI / 2, 0, 0) };
    expect(rayBox(new Vector3(2.5, 0, 0), new Vector3(0, 0, 1), turned)).toBeNull();
    expect(rayBox(new Vector3(0, 0, 0), new Vector3(0, 0, -1), box)).toBeNull();
  });
  it('wraps angles', () => {
    expect(wrapAngle(Math.PI * 3.5)).toBeCloseTo(-Math.PI / 2);
  });
});

describe('impact damage', () => {
  it('is zero for gentle contact and grows with speed and mass', () => {
    expect(impactDamage(5, 75, Infinity)).toBe(0);
    expect(impactDamage(20, 75, Infinity)).toBeGreaterThan(impactDamage(20, 75, 20));
    expect(impactDamage(30, 20, 75)).toBeGreaterThan(impactDamage(15, 20, 75));
  });
});

describe('aim assist', () => {
  const target = { angle: 0, yawError: 0.05, pitchError: -0.05 };
  it('slows the stick on target and pulls lightly towards it', () => {
    const out = applyAimAssist({ x: 0.1, y: 0 }, target, 1, true, 1 / 60);
    expect(out.x).toBeLessThan(0.1);
    const idle = applyAimAssist({ x: 0, y: 0 }, target, 1, true, 1 / 60);
    expect(idle.x).toBeGreaterThan(0);
    expect(idle.y).toBeLessThan(0);
  });
  it('never moves the view of an idle player, and is off at zero', () => {
    expect(applyAimAssist({ x: 0, y: 0 }, target, 1, false, 1 / 60)).toEqual({ x: 0, y: 0 });
    expect(applyAimAssist({ x: 0.1, y: 0 }, target, 0, true, 1 / 60)).toEqual({ x: 0.1, y: 0 });
  });
});

describe('input', () => {
  it('follows the last device used but keeps buttons from both', () => {
    const kbm = new FakeDevice();
    const pad = new FakeDevice();
    pad.id = 'gamepad';
    const input = new InputManager([kbm, pad]);
    pad.active = true;
    pad.held.add('grab');
    pad.move.y = 1;
    input.update(0.016);
    expect(input.device).toBe('gamepad');
    expect(input.pressed('grab')).toBe(true);
    expect(input.move.y).toBe(1);
    input.clearEdges();
    pad.active = false;
    kbm.active = true;
    input.update(0.016);
    expect(input.device).toBe('keyboardMouse');
    expect(input.released('grab')).toBe(false);
  });

  it('shapes sticks: dead centre, full edge', () => {
    expect(shapeStick(0.1, 0.1, 0.16, 1.8)).toEqual({ x: 0, y: 0 });
    expect(shapeStick(0, 1, 0.16, 1.8).y).toBeCloseTo(1);
  });

  it('maps a controller to actions and reports a disconnect once', () => {
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
    let pads: Parameters<typeof makePads>[0] = [{ index: 1, connected: true, axes: [0, -1, 1, 0], buttons }];
    function makePads(p: { index: number; connected: boolean; axes: number[]; buttons: typeof buttons }[]) {
      return p;
    }
    const device = new GamepadDevice(
      () => 1,
      () => pads,
    );
    const lost = vi.fn();
    device.onDisconnect = lost;
    buttons[7].value = 0.9;
    const s = device.sample(1 / 60);
    expect([...s.held]).toEqual(['grab'] satisfies ButtonAction[]);
    expect(s.move.y).toBeCloseTo(1);
    expect(s.look.x).toBeGreaterThan(0);
    pads = [];
    expect(device.sample(1 / 60).held.size).toBe(0);
    device.sample(1 / 60);
    expect(lost).toHaveBeenCalledTimes(1);
  });
});

describe('ability slots', () => {
  const stub = () => ({ id: 'x', ready: 1, active: false, press: vi.fn(), release: vi.fn(), update: vi.fn(), cancel: vi.fn() }) satisfies Ability;
  it('drives each of the four slots from its own action', () => {
    const slots = new AbilitySlots();
    expect(slots.count).toBe(4);
    const first = stub();
    const second = stub();
    slots.equip(0, first);
    slots.equip(1, second);
    const device = new FakeDevice();
    const input = new InputManager([device]);
    device.held.add('ability2');
    input.update(0.016);
    slots.update(0.016, input);
    expect(second.press).toHaveBeenCalledTimes(1);
    expect(first.press).not.toHaveBeenCalled();
    slots.equip(1, null);
    expect(second.cancel).toHaveBeenCalled();
  });
});

describe('core', () => {
  it('event bus delivers and unsubscribes', () => {
    const bus = new EventBus<{ ping: number }>();
    const heard: number[] = [];
    const off = bus.on('ping', (n) => heard.push(n));
    bus.emit('ping', 1);
    off();
    bus.emit('ping', 2);
    expect(heard).toEqual([1]);
  });

  it('tuning clamps, saves and survives bad storage', () => {
    let saved: string | null = '{"grabRange":"oops","drag":99}';
    const store = { getItem: () => saved, setItem: (_: string, v: string) => void (saved = v) };
    const tuning = new Tuning(store);
    expect(tuning.get('grabRange')).toBe(TUNING_DEFS.grabRange.default);
    expect(tuning.get('drag')).toBe(TUNING_DEFS.drag.max);
    tuning.set('launchForce', 40);
    expect(new Tuning(store).get('launchForce')).toBe(40);
  });
});

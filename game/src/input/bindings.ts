/** Everything the game can be asked to do. Game code only ever sees these names. */
export const BUTTON_ACTIONS = [
  'grab',
  'ability2',
  'ability3',
  'ability4',
  'jump',
  'dodge',
  'pause',
  'confirm',
  'menuLeft',
  'menuRight',
  'choose1',
  'choose2',
  'choose3',
] as const;
export type ButtonAction = (typeof BUTTON_ACTIONS)[number];

/** Action that drives each ability slot. */
export const SLOT_ACTIONS = ['grab', 'ability2', 'ability3', 'ability4'] as const satisfies readonly ButtonAction[];

export type DeviceId = 'keyboardMouse' | 'gamepad';

/** Physical inputs: `KeyboardEvent.code`, or `Mouse<button>`. This file is the only place they appear. */
export const KEYBOARD_MOUSE = {
  buttons: {
    grab: ['Mouse0'],
    ability2: [],
    ability3: [],
    ability4: [],
    jump: ['Space'],
    dodge: ['ShiftLeft', 'ShiftRight'],
    pause: ['Escape'],
    confirm: ['Mouse0', 'Space', 'Enter'],
    menuLeft: ['KeyA', 'ArrowLeft'],
    menuRight: ['KeyD', 'ArrowRight'],
    choose1: ['Digit1'],
    choose2: ['Digit2'],
    choose3: ['Digit3'],
  } satisfies Record<ButtonAction, string[]> as Record<ButtonAction, string[]>,
  move: { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD' },
  /** Radians per pixel of mouse travel. */
  sensitivity: 0.0022,
};

/** Indices follow the W3C "standard" gamepad layout. */
export const GAMEPAD = {
  buttons: {
    grab: [7], // RT
    ability2: [],
    ability3: [],
    ability4: [],
    jump: [0], // A
    dodge: [1], // B
    pause: [9], // Menu
    confirm: [0], // A
    menuLeft: [14], // D-pad
    menuRight: [15],
    choose1: [],
    choose2: [],
    choose3: [],
  } satisfies Record<ButtonAction, number[]> as Record<ButtonAction, number[]>,
  moveAxes: [0, 1],
  lookAxes: [2, 3],
  deadzone: 0.16,
  /** >1 gives finer control near the centre of the stick. */
  lookCurve: 1.8,
  /** Radians per second at full tilt. */
  yawRate: 3.6,
  pitchRate: 2.4,
  /** Trigger press and release thresholds; the gap stops chatter. */
  pressAt: 0.4,
  releaseAt: 0.25,
};

export const PROMPTS: Record<DeviceId, string> = {
  keyboardMouse: 'WASD move · Hold LMB grab, release to launch · Space jump · Shift dodge · Esc pause',
  gamepad: 'LS move · RS aim · Hold RT grab, release to launch · A jump · B dodge · Menu pause',
};

export const MENU_PROMPTS: Record<DeviceId, { pick: string; again: string }> = {
  keyboardMouse: { pick: 'Move the mouse or press A / D, then click. Or press 1, 2 or 3', again: 'Click to run again' },
  gamepad: { pick: 'Left stick to choose, A to take it', again: 'Press A to run again' },
};

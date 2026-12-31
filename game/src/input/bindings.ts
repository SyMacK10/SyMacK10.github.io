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
  'menuUp',
  'menuDown',
  'choose1',
  'choose2',
  'choose3',
  'choose4',
  'reroll',
] as const;
export type ButtonAction = (typeof BUTTON_ACTIONS)[number];

/** Action that drives each ability slot. */
export const SLOT_ACTIONS = ['grab', 'ability2', 'ability3', 'ability4'] as const satisfies readonly ButtonAction[];

export type DeviceId = 'keyboardMouse' | 'gamepad';

/** Physical inputs: `KeyboardEvent.code`, or `Mouse<button>`. This file is the only place they appear. */
export const KEYBOARD_MOUSE = {
  buttons: {
    grab: ['Mouse0'],
    ability2: ['Mouse2'],
    // Jump, held.
    ability3: ['Space'],
    ability4: ['KeyQ'],
    jump: ['Space'],
    dodge: ['ShiftLeft', 'ShiftRight'],
    pause: ['Escape'],
    confirm: ['Mouse0', 'Space', 'Enter'],
    menuLeft: ['KeyA', 'ArrowLeft'],
    menuRight: ['KeyD', 'ArrowRight'],
    choose1: ['Digit1'],
    choose2: ['Digit2'],
    choose3: ['Digit3'],
    choose4: ['Digit4'],
    menuUp: ['KeyW', 'ArrowUp'],
    menuDown: ['KeyS', 'ArrowDown'],
    reroll: ['KeyR'],
  } satisfies Record<ButtonAction, string[]> as Record<ButtonAction, string[]>,
  move: { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD' },
  /** Radians per pixel of mouse travel. */
  sensitivity: 0.0022,
};

/** Indices follow the W3C "standard" gamepad layout. */
export const GAMEPAD = {
  buttons: {
    grab: [7], // RT
    ability2: [6], // LT
    ability3: [0], // A, held
    ability4: [3], // Y
    jump: [0], // A
    dodge: [1], // B
    pause: [9], // Menu
    confirm: [0], // A
    menuLeft: [14], // D-pad
    menuRight: [15],
    choose1: [],
    choose2: [],
    choose3: [],
    choose4: [],
    menuUp: [12],
    menuDown: [13],
    reroll: [2], // X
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

/** Shown in play. The later ones appear with the tier that brings them. */
export const PROMPTS: Record<DeviceId, { base: string; tiers: string[]; end: string }> = {
  keyboardMouse: {
    base: 'WASD move · Hold LMB grab, release to launch · Space jump · Shift dodge',
    tiers: ['RMB burst: tap or hold', 'Hold Space in the air: hover', 'Q singularity'],
    end: 'Esc pause',
  },
  gamepad: {
    base: 'LS move · RS aim · Hold RT grab, release to launch · A jump · B dodge',
    tiers: ['LT burst: tap or hold', 'Hold A in the air: hover', 'Y singularity'],
    end: 'Menu pause',
  },
};

/** Key or button of each ability slot, for the icons. */
export const SLOT_LABELS: Record<DeviceId, string[]> = {
  keyboardMouse: ['LMB', 'RMB', 'Space', 'Q'],
  gamepad: ['RT', 'LT', 'A', 'Y'],
};

export const MENU_PROMPTS: Record<DeviceId, { pick: string; reroll: string; again: string; next: string; lab: string; skip: string }> = {
  keyboardMouse: {
    pick: 'Move the mouse or press A / D, then click. Or press its number',
    reroll: 'R for other cards',
    again: 'Click to continue',
    next: 'Click to go on',
    lab: 'Move the mouse or press W / S, click to buy. R to wake up',
    skip: 'Click to skip',
  },
  gamepad: {
    pick: 'Left stick to choose, A to take it',
    reroll: 'X for other cards',
    again: 'Press A to continue',
    next: 'Press A to go on',
    lab: 'Left stick to choose, A to buy. X to wake up',
    skip: 'Press A to skip',
  },
};

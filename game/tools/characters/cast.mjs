/**
 * Who to download from the OpenGame Game Character Database, and how to cut them down for the game.
 * Every character there has the same skeleton, so changing an id is enough to swap a body;
 * only `zoneOf`, which sorts its colours into zones that can be repainted, is specific to one model.
 */
import { bone } from './skeleton.mjs';

const HEAD = bone('head');
const NECK = bone('neck');
const LEGS = new Set(['l', 'r'].flatMap((s) => ['upperleg', 'lowerleg', 'foot', 'toes'].map((b) => bone(`${b}.${s}`))));
const FEET = new Set(['l', 'r'].flatMap((s) => ['foot', 'toes'].map((b) => bone(`${b}.${s}`))));
const HANDS = new Set(['l', 'r'].map((s) => bone(`hand.${s}`)));

/** Which side the trooper's red knee pad is on. */
const KNEE_ON_RIGHT = true;

/** Hue in degrees, saturation and brightness from 0 to 1. */
function hsv(r, g, b) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max / 255];
}

export const CAST = {
  hero: {
    id: 'istra-ember-of-quarry',
    triangles: 16000,
    texture: 2048,
    zones: ['fixed', 'skin', 'hair', 'top', 'plates', 'trousers', 'straps'],
    zoneOf(r, g, b, at) {
      const [h, s, v] = hsv(r, g, b);
      const red = (h < 14 || h > 345) && s > 0.5;
      if (at.bone === HEAD) {
        if (red && at.y < 1.57) return 'top';
        // The goggles hang here, moved by the head.
        if (at.y < 1.5 && (v < 0.62 || s < 0.12)) return 'straps';
        if (v > 0.62 && s > 0.12 && s < 0.6 && h > 8 && h < 40) return 'skin';
        if (at.z > 0.05 && at.y < 1.68 && s < 0.2) return 'fixed';
        return 'hair';
      }
      if (red && v > 0.25) return 'top';
      if (HANDS.has(at.bone)) return 'skin';
      if (s < 0.24 && v > 0.55) return 'plates';
      if (v > 0.72 && s < 0.5) return at.bone === NECK ? 'skin' : 'plates';
      if (FEET.has(at.bone)) return 'straps';
      if (LEGS.has(at.bone)) return s > 0.36 && v > 0.3 ? 'straps' : 'trousers';
      return at.y < 0.97 && s < 0.34 ? 'trousers' : 'straps';
    },
  },
  trooper: {
    id: 'istra-ember-of-switchyard',
    triangles: 7000,
    texture: 1024,
    // Painted for softer light than the game's.
    gain: 1.25,
    rifle: true,
    zones: ['fixed', 'suit', 'trim', 'hose', 'visor'],
    zoneOf(r, g, b, at) {
      const [h, s, v] = hsv(r, g, b);
      if (at.bone === HEAD && at.z > 0.03 && at.y > 1.6 && at.y < 1.72 && h < 42 && s > 0.55 && v > 0.35) return 'visor';
      if ((h < 16 || h > 340) && s > 0.45 && v > 0.22) return 'hose';
      // One knee pad is a duller red.
      if (h < 24 && s > 0.45 && v > 0.3 && at.x > 0 === KNEE_ON_RIGHT && at.y > 0.44 && at.y < 0.62 && at.z > 0.03) return 'hose';
      if (h < 60 && s > 0.5 && v > 0.42) return 'trim';
      return 'suit';
    },
  },
  parka: {
    id: 'neri-gale-of-switchyard',
    triangles: 7000,
    texture: 1024,
    rifle: true,
    zones: ['fixed', 'suit', 'trim', 'straps', 'visor'],
    zoneOf(r, g, b, at) {
      const [h, s, v] = hsv(r, g, b);
      if (h > 25 && h < 60 && s > 0.55 && v > 0.45) return 'trim';
      if (at.bone === HEAD && at.z > 0.06 && at.y > 1.6 && at.y < 1.72 && v < 0.35) return 'visor';
      if (h > 30 && h < 80 && s > 0.2 && v > 0.2) return 'straps';
      return 'suit';
    },
  },
  bruiser: {
    id: 'kestrel-braid',
    triangles: 8000,
    texture: 1024,
    zones: ['fixed', 'suit', 'plates', 'visor'],
    zoneOf(r, g, b, at) {
      const [h, s, v] = hsv(r, g, b);
      if (at.bone === HEAD && at.z > 0.06 && at.y > 1.62 && at.y < 1.7 && h > 14 && h < 45 && s > 0.28 && v > 0.45) return 'visor';
      if (h > 14 && h < 50 && ((s > 0.33 && v > 0.42) || (s > 0.52 && v > 0.24))) return 'plates';
      return 'suit';
    },
  },
  boss: {
    id: 'demir-aslan',
    triangles: 10000,
    texture: 1024,
    rifle: true,
    zones: ['fixed', 'suit', 'plates', 'steel', 'glow', 'skin'],
    zoneOf(r, g, b, at) {
      const [h, s, v] = hsv(r, g, b);
      if (at.bone === HEAD || (at.bone === NECK && h > 8 && h < 40 && s > 0.25)) return 'skin';
      if (h > 14 && h < 45 && s > 0.7 && v > 0.7) return 'glow';
      if ((h < 16 || h > 335) && s > 0.35 && v > 0.16) return 'plates';
      if (s < 0.2 && v > 0.25) return 'steel';
      return 'suit';
    },
  },
  marksman: {
    id: 'rhea-bracket',
    triangles: 6000,
    texture: 1024,
    gain: 1.35,
    rifle: true,
    zones: ['fixed', 'suit', 'plates', 'helmet'],
    zoneOf(r, g, b, at) {
      const [, s, v] = hsv(r, g, b);
      if (at.bone === HEAD) return s > 0.25 && at.z > 0.05 && at.y > 1.6 && at.y < 1.74 ? 'fixed' : 'helmet';
      return v > 0.36 && at.z > 0.02 ? 'plates' : 'suit';
    },
  },
  suppressor: {
    id: 'neri-flint-of-glasshouse',
    triangles: 7000,
    texture: 1024,
    zones: ['fixed', 'suit', 'trim', 'visor'],
    zoneOf: glasshouse,
  },
  controller: {
    id: 'sorel-flint-of-glasshouse',
    triangles: 9000,
    texture: 1024,
    zones: ['fixed', 'suit', 'trim', 'visor'],
    zoneOf: glasshouse,
  },
  commander: {
    id: 'venn-flint-of-quarry',
    triangles: 9000,
    texture: 1024,
    rifle: true,
    zones: ['fixed', 'suit', 'trim'],
    zoneOf(r, g, b, at) {
      const [h, s, v] = hsv(r, g, b);
      if (at.bone === HEAD && at.z > 0.06 && at.y > 1.58 && at.y < 1.74 && h > 10 && h < 40 && s > 0.2) return 'fixed';
      return (h < 16 || h > 345) && s > 0.42 && v > 0.2 ? 'trim' : 'suit';
    },
  },
};

/** White gear with purple panels: the purple is what gets repainted. */
function glasshouse(r, g, b, at) {
  const [h, s, v] = hsv(r, g, b);
  if (h > 235 && h < 330 && s > 0.14 && v > 0.12) return 'trim';
  if (at.bone === HEAD) return at.z > 0.08 && at.y > 1.6 && at.y < 1.74 && v < 0.3 ? 'visor' : 'fixed';
  return 'suit';
}

/**
 * The game's clips, cut from the database's. `from` and `to` are seconds. `turn` points the legs that many
 * degrees to the right while the chest keeps facing ahead, and `lean` tips the body that far towards where it is going.
 * `upper` is for clips shown from the waist up on top of other legs: it squares the hips and puts their twist in the
 * waist, or the arms would point wherever those legs do. `seconds` stretches a clip to that length.
 */
export const CLIPS = {
  idle: { of: 'breathing_idle', loop: true },
  run: { of: 'standard_run', loop: true },
  sprint: { of: 'fast_run', loop: true },
  walk: { of: 'standard_walk', loop: true },
  back: { of: 'run_backward', loop: true },
  strafeRight: { of: 'standard_run', loop: true, turn: 70 },
  strafeLeft: { of: 'standard_run', loop: true, turn: -70 },
  air: { of: 'falling_idle', loop: true },
  dodgeForward: { of: 'fast_run', to: 0.4, lean: 28 },
  dodgeBack: { of: 'run_backward', to: 0.4, lean: -22 },
  dodgeRight: { of: 'fast_run', to: 0.4, turn: 70, lean: 24 },
  dodgeLeft: { of: 'fast_run', to: 0.4, turn: -70, lean: 24 },
  carry: { of: 'magic_2h_beam', from: 1.5, to: 3, loop: true, upper: true },
  cast: { of: 'magic_1h_forward', from: 0.8, to: 1.6, upper: true },
  aim: { of: 'rifle_aim_idle', loop: true, upper: true },
  shoot: { of: 'firing_rifle', to: 0.7, upper: true },
  block: { of: 'sword_and_shield_block', loop: true, upper: true },
  blockHit: { of: 'sword_and_shield_block', to: 0.7, upper: true },
  bash: { of: 'boxing_jab', from: 0.3, to: 0.9, upper: true },
  hit: { of: 'livershot_knockdown', from: 0.35, to: 2.1 },
  standUp: { of: 'getting_up', seconds: 2.33 },
  slam: { of: 'magic_2h_slam', from: 0.6, to: 2.1 },
};

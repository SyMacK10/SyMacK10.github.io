import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import type { Game } from '../Game';

const RANGE = 25;
const FULL_IMPULSE = 1600;

/** Strength of the slow and the fast motor, 0 to 1, and for how long. */
export type Motor = (slow: number, fast: number, seconds: number) => void;

/** Controller vibration, driven by the same events as everything else that is felt. Never the only sign of anything. */
export function setupRumble(game: Game, motor: Motor): void {
  const { events, player } = game;
  const near = (point: Vector3) => clamp01(1 - Vector3.Distance(point, player.position) / RANGE);
  events.on('grab', () => motor(0.1, 0.35, 0.07));
  events.on('throw', ({ entity }) => motor(0.35 + 0.4 * clamp01(entity.mass / 200), 0.4, 0.13));
  events.on('impact', (e) => {
    if (!e.thrown) return;
    const strength = clamp01(e.impulse / FULL_IMPULSE) * near(e.point);
    if (strength > 0.05) motor(0.8 * strength, 0.3 * strength, 0.1);
  });
  events.on('blast', (e) => motor(0.9 * near(e.point), 0.5 * near(e.point), 0.25));
  events.on('thud', (e) => motor(e.strength * near(e.point), 0, 0.15));
  events.on('hurt', (e) => motor(0.5, clamp01(e.amount / 25), 0.16));
  events.on('shove', () => motor(0.5, 0.3, 0.14));
  events.on('strike', (e) => motor(e.heavy ? 0.6 : 0.15, e.heavy ? 0.5 : 0.35, e.heavy ? 0.12 : 0.05));
  events.on('dash', () => motor(0.2, 0.5, 0.12));
  events.on('tempo', (e) => e.on && motor(0.3, 0, 0.12));
  events.on('timestop', () => motor(0.8, 0.2, 0.3));
  events.on('bolt', () => motor(0, 0.22, 0.05));
  events.on('reaction', (e) => motor(0.4 * near(e.point), 0.7 * near(e.point), 0.2));
  events.on('cataclysm', () => motor(1, 0.5, 0.5));
  events.on('singularity', (e) => motor(e.on ? 0.6 : 1, 0.4, e.on ? 0.4 : 0.5));
}

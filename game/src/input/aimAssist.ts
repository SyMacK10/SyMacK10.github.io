import { clamp, clamp01 } from '../core/math';
import type { Axis2 } from './InputManager';

/** Assist fades out at this angle from the target's edge. */
export const ASSIST_CONE = 0.12;
const MAX_SLOWDOWN = 0.65;
const MAGNET_RATE = 3;
const MAX_MAGNET_SPEED = 0.35;

export interface AssistTarget {
  /** Angle from the reticle to the nearest edge of the target, radians. */
  angle: number;
  /** Signed turn needed to face the target's centre. */
  yawError: number;
  pitchError: number;
}

/** Controller only: slow the stick near a target and pull lightly towards it while the player is acting. */
export function applyAimAssist(
  look: Axis2,
  target: AssistTarget | null,
  strength: number,
  playerActing: boolean,
  dt: number,
): Axis2 {
  if (!target || strength <= 0) return { x: look.x, y: look.y };
  const near = clamp01(1 - target.angle / ASSIST_CONE);
  const slow = 1 - MAX_SLOWDOWN * strength * near;
  const out = { x: look.x * slow, y: look.y * slow };
  if (playerActing) {
    const pull = MAGNET_RATE * strength * near;
    const cap = MAX_MAGNET_SPEED * strength;
    out.x += clamp(target.yawError * pull, -cap, cap) * dt;
    out.y += clamp(target.pitchError * pull, -cap, cap) * dt;
  }
  return out;
}

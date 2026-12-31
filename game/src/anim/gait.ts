import { clamp } from '../core/math';
import type { Animator } from './Animator';

/** Ground speed in m/s at which each clip's feet stop sliding, for clips that do not say. */
const STRIDE: Record<string, number> = { walk: 1.7, run: 5.2, back: 2.6, strafeLeft: 4, strafeRight: 4 };
/** Faster than this is a sprint, if there is a clip for it. */
const SPRINT = 5.6;

/** Pick legs to suit a velocity, relative to which way the body faces. */
export function gait(animator: Animator, vx: number, vz: number, yaw: number, scale = 1): void {
  const speed = Math.hypot(vx, vz);
  if (speed < 0.5) {
    animator.play('idle');
    return;
  }
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const ahead = vx * sin + vz * cos;
  const right = vx * cos - vz * sin;
  let name = 'run';
  if (Math.abs(right) > Math.abs(ahead)) {
    name = right > 0 ? 'strafeRight' : 'strafeLeft';
  } else if (ahead < 0) {
    name = 'back';
  } else if (speed < 2.4) {
    name = 'walk';
  } else if (speed > SPRINT * scale && animator.has('sprint')) name = 'sprint';
  const stride = animator.stride(name) || STRIDE[name];
  animator.play(name, { speed: clamp(speed / (stride * scale), 0.5, 2) });
}

import { gait } from '../anim/gait';
import { wrapAngle } from '../core/math';
import type { CharacterView } from './CharacterView';

export interface PlayerMotion {
  vx: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  /** Direction of a dodge in progress. */
  dodge: number | null;
  carrying: boolean;
  down: boolean;
}

const DODGES = ['dodgeForward', 'dodgeRight', 'dodgeBack', 'dodgeLeft'];

/** Chooses the hero's animations from what the player is doing. */
export class PlayerLook {
  private time = 0;
  private carried = false;
  private wasDown = false;

  constructor(readonly view: CharacterView) {}

  /** Simulated time only, so hit-stop freezes the hero too. */
  advance(dt: number): void {
    this.time += dt;
  }

  cast(): void {
    this.view.animator.overlay('cast', { restart: true });
  }

  /** One blow of many: left, right, and now and then with everything. */
  strike(count: number): void {
    const heavy = count % 5 === 0;
    this.view.animator.overlay(heavy ? 'slam' : count % 2 ? 'bash' : 'cast', { restart: true, speed: heavy ? 2 : 2.6 });
  }

  throwOne(right: boolean): void {
    this.view.animator.overlay(right ? 'cast' : 'shoot', { restart: true, speed: 1.9 });
  }

  /** For the scene at the start of a run: flat on the ground, then getting up. */
  lie(dt: number, rising: boolean): void {
    const { animator } = this.view;
    animator.overlay(null);
    animator.play('standUp', { loop: false, speed: rising ? 1 : 0, fade: 0, restart: !this.wasDown });
    this.wasDown = true;
    animator.update(dt);
    this.view.applyPose(animator.pose);
  }

  /** For menus: standing about. */
  stand(dt: number): void {
    const { animator } = this.view;
    animator.overlay(null);
    animator.play('idle', { loop: true });
    this.wasDown = this.carried = false;
    animator.update(dt);
    this.view.applyPose(animator.pose);
  }

  update(m: PlayerMotion): void {
    const { animator } = this.view;
    if (this.time === 0) return;
    if (m.down) {
      // The first frame of getting up is lying flat.
      animator.overlay(null);
      animator.play('standUp', { speed: 0, fade: 0.35, restart: !this.wasDown });
    } else if (m.dodge !== null) {
      const quarter = Math.round(wrapAngle(m.dodge - m.yaw) / (Math.PI / 2));
      animator.play(DODGES[(quarter + 4) % 4], { loop: false, speed: 1.7, fade: 0.06 });
    } else if (!m.grounded) animator.play('air', { fade: 0.12 });
    else gait(animator, m.vx, m.vz, m.yaw);
    this.wasDown = m.down;

    if (m.carrying) animator.overlay('carry', { loop: true });
    else if (this.carried) this.cast();
    this.carried = m.carrying;
    animator.update(this.time);
    this.view.applyPose(animator.pose);
    this.time = 0;
  }
}

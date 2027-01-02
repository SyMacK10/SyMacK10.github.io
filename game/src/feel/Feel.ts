import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { CameraRig } from '../camera/CameraRig';
import { clamp01, lerp } from '../core/math';
import type { EventBus, GameEvents } from '../core/events';
import type { Player } from '../entities/Player';

const FULL_IMPULSE = 1600;
const SHAKE_RANGE = 35;
const STOP_MIN = 0.03;
const STOP_MAX = 0.1;
const STOP_STRIKE = 0.05;
/** Gap between hit-stops, so a crate tumbling through a pile does not stutter. */
const STOP_COOLDOWN = 0.18;

/** Camera shake and hit-stop, driven only by game events. */
export class Feel {
  private stop = 0;
  private cooldown = 0;

  constructor(events: EventBus<GameEvents>, camera: CameraRig, player: Player) {
    events.on('impact', (e) => {
      const strength = clamp01(e.impulse / FULL_IMPULSE);
      const near = clamp01(1 - Vector3.Distance(e.point, player.position) / SHAKE_RANGE);
      camera.addShake((0.2 + 0.6 * strength) * near * (e.thrown ? 1 : 0.4));
      const hitEnemy = e.a.kind === 'enemy' || e.b?.kind === 'enemy';
      if (e.thrown && hitEnemy && this.cooldown <= 0) {
        this.stop = lerp(STOP_MIN, STOP_MAX, strength);
        this.cooldown = this.stop + STOP_COOLDOWN;
      }
    });
    events.on('throw', () => camera.addShake(0.22));
    const quake = (point: Vector3, amount: number) => {
      const near = clamp01(1 - Vector3.Distance(point, player.position) / SHAKE_RANGE);
      camera.addShake(amount * near);
    };
    events.on('thud', (e) => quake(e.point, e.strength * 0.9));
    events.on('blast', (e) => quake(e.point, e.color === 'gravity' ? 0.45 : 0.75));
    events.on('strike', (e) => {
      camera.addShake(e.heavy ? 0.28 : 0.09);
      if (!e.heavy || this.cooldown > 0) return;
      this.stop = STOP_STRIKE;
      this.cooldown = this.stop + STOP_COOLDOWN;
    });
    events.on('timestop', () => camera.addShake(0.35));
    events.on('reaction', (e) => quake(e.point, 0.35));
    events.on('shove', () => camera.addShake(0.25));
    events.on('singularity', (e) => camera.addShake(e.on ? 0.5 : 0.7));
    events.on('train', ({ at }) => camera.addShake(at ? 0.12 : 0.3));
    events.on('yank', (e) => quake(e.point, 0.35));
  }

  /** Real time in. True while the simulation should stay frozen. */
  update(dt: number): boolean {
    this.cooldown -= dt;
    if (this.stop <= 0) return false;
    this.stop -= dt;
    return true;
  }

  clear(): void {
    this.stop = 0;
  }
}

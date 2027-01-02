import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Boss } from '../entities/Boss';
import { Enemy } from '../entities/Enemy';
import type { Ability, AbilityContext } from './Ability';

const CHARGES = 2;
const SPEED = 44;
const TIME = 0.25;
/** How long they shoot at what is left behind. */
const FOOLED = 1.8;
const TOUCH = { range: 1.3, damage: 34, push: 9, lift: 5, heaviest: 250 };
const DEVIL = { radius: 4.5, damage: 40, push: 14, delay: 0.15 };
/** Steeper than this it cannot go. */
const STEEP = 0.8;

/** Shares its button with jump: press it again in the air and be somewhere else. Those watching go on shooting at where that was. */
export class DashAbility implements Ability {
  readonly id = 'dash';
  private charges = CHARGES;
  private readonly met = new Set<Enemy>();

  constructor(private readonly ctx: AbilityContext) {}

  get ready(): number {
    return this.charges / CHARGES;
  }

  get active(): boolean {
    return this.met.size > 0 && this.ctx.player.dashing;
  }

  press(): void {
    const { player, camera, events, blasts, has } = this.ctx;
    if (player.grounded || player.jumped || player.dashing || this.charges < 1) return;
    this.charges--;
    const way = player.wish.clone();
    const { forward } = camera;
    // Where the view points, up and down included, unless it is to go sideways or back.
    const ahead = way.x * forward.x + way.z * forward.z;
    if (way.length() < 0.1 || ahead > 0.6 * way.length() * Math.hypot(forward.x, forward.z)) way.copyFrom(forward);
    way.y = Math.max(-STEEP, Math.min(STEEP, way.y));
    way.normalize();
    const from = player.position.clone();
    player.leaveBehind(FOOLED);
    player.dash(way, SPEED, TIME);
    this.met.clear();
    events.emit('dash', { from, direction: way.clone() });
    if (has('devil')) blasts.add({ point: from.add(new Vector3(0, -0.6, 0)), ...DEVIL, color: 'dust' });
  }

  release(): void {}

  cancel(): void {
    this.met.clear();
  }

  update(): void {
    const { player, entities, events, hit } = this.ctx;
    if (player.grounded) this.charges = CHARGES;
    if (!player.dashing) return;
    for (const e of entities.all) {
      if (!(e instanceof Enemy) || !e.alive || e.held || this.met.has(e)) continue;
      const to = e.center.subtract(player.position);
      if (Math.hypot(to.x, to.z) > TOUCH.range + e.def.radius || Math.abs(to.y) > 1.6) continue;
      this.met.add(e);
      to.y = 0;
      to.normalize();
      events.emit('strike', { entity: e, point: e.center.clone(), direction: to, heavy: false });
      if (!(e instanceof Boss) && e.mass < TOUCH.heaviest) {
        e.tumble();
        e.launch(to.scaleInPlace(TOUCH.push).addInPlaceFromFloats(0, TOUCH.lift, 0), Vector3.Zero(), 0);
      }
      hit(e, TOUCH.damage);
    }
  }
}

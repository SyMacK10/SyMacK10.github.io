import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import type { Element } from '../combat/Ground';
import { Enemy } from '../entities/Enemy';
import { Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import type { Attunement } from './Attunement';
import { aimPoint } from './targeting';

const RANGE = 26;
const COOLDOWN = 3.4;
const SKY = 34;
const WAVE = { push: 9, damage: 14, heaviest: 250 };

/** All of an element at once, where the reticle is: an eruption, a wave, a lightning strike. */
export class CastAbility implements Ability {
  readonly id = 'cast';
  readonly active = false;
  private cooldown = 0;

  constructor(
    private readonly ctx: AbilityContext,
    private readonly element: Attunement,
  ) {
    ctx.events.on('death', ({ kind }) => {
      if (kind === 'enemy' && ctx.has('rain')) this.cooldown = 0;
    });
  }

  get ready(): number {
    return 1 - clamp01(this.cooldown / COOLDOWN);
  }

  press(): void {
    if (this.cooldown > 0) return;
    const { player } = this.ctx;
    const at = aimPoint(this.ctx, player.position);
    const to = at.subtract(player.position);
    if (to.length() > RANGE) at.copyFrom(player.position).addInPlace(to.normalize().scaleInPlace(RANGE));
    const point = onFloor(this.ctx, at, player.position);
    if (!point) return;
    this.cooldown = COOLDOWN;
    player.look.cast();
    unleash(this.ctx, this.element.now, point, 1);
  }

  release(): void {}

  cancel(): void {}

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
  }
}

/** The floor at or below a point, seen from `eye`: not behind the wall that was aimed at. */
export function onFloor({ physics }: AbilityContext, at: Vector3, eye: Vector3): Vector3 | null {
  const back = at.subtract(at.subtract(eye).normalize().scaleInPlace(0.35));
  return physics.raycast(back.add(new Vector3(0, 0.2, 0)), back.add(new Vector3(0, -30, 0)), Layer.World)?.point ?? null;
}

/** One of the three in earnest. `size` scales how far it reaches. */
export function unleash(ctx: AbilityContext, element: Element, point: Vector3, size: number): void {
  const { blasts, ground, entities, hit, events } = ctx;
  const above = point.add(new Vector3(0, 0.3, 0));
  if (element === 'fire') {
    blasts.add({ point: above, radius: 5 * size, damage: 75, push: 9, color: 'fire' });
    ground.add('fire', above, 3.8 * size, 8);
    return;
  }
  if (element === 'water') {
    const radius = 5.6 * size;
    events.emit('blast', { point: above, radius, color: 'water' });
    for (const e of [...entities.all]) {
      if (e.disposed || e.held || !Number.isFinite(e.mass)) continue;
      const away = e.center.subtract(point);
      if (Math.hypot(away.x, away.z) > radius || Math.abs(away.y) > 3) continue;
      ground.afflict(e, 'water');
      if (e.mass > WAVE.heaviest || !e.liftable || (e.kind === 'prop' && !e.grabbable)) continue;
      away.y = 0;
      away.normalize().scaleInPlace(WAVE.push).addInPlaceFromFloats(0, 3, 0);
      if (e instanceof Enemy) {
        e.tumble();
        hit(e, WAVE.damage);
      }
      if (!e.disposed) e.setOwnVelocity(e.ownVelocity().addInPlace(away));
    }
    ground.add('water', above, radius, 16);
    return;
  }
  ground.arc(point.add(new Vector3(3, SKY, 2)), point);
  ground.arc(point.add(new Vector3(1, SKY * 0.5, -1)), point);
  blasts.add({ point: above, radius: 3.4 * size, damage: 120, push: 7, color: 'storm' });
  for (const e of [...entities.all]) if (e.kind === 'enemy' && e.alive && Vector3.Distance(e.center, above) < 3.4 * size) ground.afflict(e, 'storm');
  ground.add('storm', above, 2.4 * size, 4);
}

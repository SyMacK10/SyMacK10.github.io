import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Element } from '../combat/Ground';
import { Boss } from '../entities/Boss';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Shield } from '../entities/Shield';
import { Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import type { Attunement } from './Attunement';
import { aimPoint } from './targeting';

const EVERY: Record<Element, number> = { fire: 0.34, water: 0.16, storm: 0.42 };
const SPEED = { fire: 40, water: 34 };
const DAMAGE: Record<Element, number> = { fire: 30, water: 9, storm: 34 };
const LEAVES: Record<Element, [radius: number, seconds: number]> = { fire: [1.5, 6], water: [1.7, 14], storm: [1.3, 2.5] };
/** Water pushes. */
const PUSH = 3.2;
const REACH = 38;
const TWIN = 4;
const SPREAD = 0.012;
const STOPS = Layer.World | Layer.Post | Layer.Prop | Layer.Enemy | Layer.Guard | Layer.Giant;

/** One after the other for as long as it is held. Where they land, some of it stays. */
export class BoltAbility implements Ability {
  readonly id = 'bolt';
  readonly ready = 1;
  private down = false;
  private wait = 0;
  private count = 0;
  private hand = 1;

  constructor(
    private readonly ctx: AbilityContext,
    private readonly element: Attunement,
  ) {
    ctx.bolts.onHit = (kind, point, way, entity) => this.land(kind, point, way, entity);
  }

  get active(): boolean {
    return this.down;
  }

  press(): void {
    this.down = true;
  }

  release(): void {
    this.down = false;
  }

  cancel(): void {
    this.down = false;
  }

  update(dt: number): void {
    this.wait -= dt;
    if (!this.down || this.wait > 0) return;
    const { now, next, known } = this.element;
    this.wait = EVERY[now];
    this.send(now);
    if (this.ctx.has('twin') && known > 1 && ++this.count % TWIN === 0) this.send(next);
  }

  private send(kind: Element): void {
    const { player, camera, physics, bolts, events, ground } = this.ctx;
    this.hand = -this.hand;
    const right = new Vector3(camera.forward.z, 0, -camera.forward.x).normalize();
    const from = player.position.add(right.scaleInPlace(0.35 * this.hand)).addInPlaceFromFloats(camera.forward.x * 0.5, 0.45, camera.forward.z * 0.5);
    const way = aimPoint(this.ctx, from).subtract(from);
    const far = way.length();
    way.normalize();
    player.look.throwOne(this.hand > 0);
    events.emit('bolt', { point: from, element: kind });
    if (kind === 'storm') {
      // There before one can see it.
      const hit = physics.raycast(from, from.add(way.scale(REACH)), STOPS);
      const end = hit?.point ?? from.add(way.scale(REACH));
      ground.arc(from, end);
      if (hit) this.land('storm', end, way, hit.body ? physics.owners.get(hit.body) : undefined);
      return;
    }
    if (kind === 'water') {
      const r = () => (Math.random() - 0.5) * 2 * SPREAD;
      way.addInPlaceFromFloats(r(), r() + (far / SPEED.water) * 0.13, r());
    }
    bolts.throw(kind, from, way.scaleInPlace(SPEED[kind]));
  }

  private land(kind: Element, point: Vector3, way: Vector3, entity: Entity | undefined): void {
    const { ground, hit, events } = this.ctx;
    events.emit('spill', { point: point.clone(), element: kind });
    if (entity && !entity.disposed) {
      if (entity instanceof Enemy && !(entity instanceof Boss)) {
        if (kind === 'water') entity.setOwnVelocity(entity.ownVelocity().addInPlace(new Vector3(way.x, 0, way.z).normalize().scaleInPlace(PUSH * Math.min(1, 75 / entity.mass))));
        else entity.flinch(0.2);
      }
      ground.afflict(entity, kind);
      if (entity.alive && !entity.disposed) hit(entity, DAMAGE[kind] * (entity instanceof Shield ? 1.3 : 1));
    }
    const [radius, seconds] = LEAVES[kind];
    // A little back from the wall it hit.
    const back = point.subtract(new Vector3(way.x, 0, way.z).normalize().scaleInPlace(0.25));
    ground.add(kind, back, radius, seconds);
  }
}

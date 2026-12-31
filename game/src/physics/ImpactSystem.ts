import type { IPhysicsCollisionEvent } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { EventBus, GameEvents } from '../core/events';
import type { Entity } from '../entities/Entity';
import type { EntityWorld } from '../entities/EntityWorld';
import { MIN_IMPACT_SPEED, impactDamage, reducedMass } from './impactDamage';
import type { PhysicsWorld } from './PhysicsWorld';

const LIMB_SHARE = 0.4;

interface Contact {
  a: Entity;
  b: Entity | undefined;
  point: Vector3;
  normal: Vector3;
  speed: number;
  /** Share of the body's mass behind the hit: less for a ragdoll's arm or leg. */
  share: number;
}

/** Turns raw physics contacts into damage and `impact` events, once the step is finished. */
export class ImpactSystem {
  private readonly contacts = new Map<string, Contact>();
  private readonly ids = new WeakMap<Entity, number>();
  private nextId = 1;

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly entities: EntityWorld,
    private readonly events: EventBus<GameEvents>,
    private readonly damage: (entity: Entity, amount: number, impact: { impulse: number; other: Entity | undefined }) => void,
  ) {
    physics.plugin.onCollisionObservable.add((e) => this.collect(e));
  }

  /** Remember velocities before the solver changes them. */
  beforeStep(): void {
    for (const e of this.entities.all) e.body.getLinearVelocityToRef(e.lastVelocity);
  }

  afterStep(): void {
    if (this.contacts.size === 0) return;
    const contacts = [...this.contacts.values()];
    this.contacts.clear();
    for (const { a, b, point, normal, speed, share } of contacts) {
      // Broken by an earlier contact in this same step.
      if (a.disposed || b?.disposed) continue;
      a.onImpact();
      b?.onImpact();
      if (speed < MIN_IMPACT_SPEED) continue;
      const massB = b?.impactMass ?? Infinity;
      const impulse = reducedMass(a.impactMass, massB) * speed * share;
      const amount = impactDamage(speed, a.impactMass, massB) * share * Math.max(a.power, b?.power ?? 1);
      const thrown = a.thrown || (b?.thrown ?? false);
      this.events.emit('impact', {
        a,
        b,
        point,
        normal,
        speed,
        impulse,
        damageA: amount,
        damageB: b ? amount : 0,
        thrown,
      });
      this.damage(a, amount, { impulse, other: b });
      if (b && !b.disposed) this.damage(b, amount, { impulse, other: a });
    }
  }

  private collect(e: IPhysicsCollisionEvent): void {
    const { owners } = this.physics;
    const first = owners.get(e.collider);
    const second = owners.get(e.collidedAgainst);
    if (first === second) return;
    const a = first ?? second;
    if (!a || !e.normal || !e.point) return;
    const b = first ? second : undefined;
    const whole = (entity: Entity | undefined) => !entity || entity.body === e.collider || entity.body === e.collidedAgainst;
    const share = whole(a) && whole(b) ? 1 : LIMB_SHARE;
    const vb = b?.lastVelocity ?? Vector3.ZeroReadOnly;
    const n = e.normal;
    const v = a.lastVelocity;
    const speed = Math.abs((v.x - vb.x) * n.x + (v.y - vb.y) * n.y + (v.z - vb.z) * n.z);
    // Several contact points may start at once for one pair: keep the hardest.
    const key = `${this.id(a)}:${b ? this.id(b) : 0}`;
    const known = this.contacts.get(key);
    if (known && known.speed * known.share >= speed * share) return;
    this.contacts.set(key, { a, b, point: e.point.clone(), normal: n.clone(), speed, share });
  }

  private id(entity: Entity): number {
    let id = this.ids.get(entity);
    if (!id) this.ids.set(entity, (id = this.nextId++));
    return id;
  }
}

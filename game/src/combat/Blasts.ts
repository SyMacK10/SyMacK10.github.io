import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import type { BlastColor, EventBus, GameEvents } from '../core/events';
import type { Entity } from '../entities/Entity';
import type { EntityWorld } from '../entities/EntityWorld';
import type { Player } from '../entities/Player';

export interface Blast {
  point: Vector3;
  radius: number;
  damage: number;
  color: BlastColor;
  /** Outward speed given to a 60 kg body at the centre. Negative pulls inwards. */
  push?: number;
  /** Damage to the player at the centre; none if left out. */
  hurtsPlayer?: number;
  /** Seconds until it goes off: chained barrels ripple rather than vanish at once. */
  delay?: number;
  ignore?: Entity | ReadonlySet<Entity>;
}

const DEFAULT_PUSH = 13;
/** Damage at the rim, as a share of the damage at the centre. */
const RIM = 0.4;

/** Explosions and implosions. Queued, so one can set off another without recursion. */
export class Blasts {
  private queue: Blast[] = [];

  constructor(
    private readonly entities: EntityWorld,
    private readonly events: EventBus<GameEvents>,
    private readonly player: Player,
    private readonly hit: (entity: Entity, damage: number, velocity: Vector3) => void,
  ) {}

  add(blast: Blast): void {
    this.queue.push({ ...blast, point: blast.point.clone() });
  }

  update(dt: number): void {
    if (this.queue.length === 0) return;
    const due: Blast[] = [];
    this.queue = this.queue.filter((b) => {
      b.delay = (b.delay ?? 0) - dt;
      if (b.delay > 0) return true;
      due.push(b);
      return false;
    });
    for (const b of due) this.explode(b);
  }

  clear(): void {
    this.queue = [];
  }

  private explode(b: Blast): void {
    this.events.emit('blast', { point: b.point, radius: b.radius, color: b.color });
    const push = b.push ?? DEFAULT_PUSH;
    const spared = b.ignore instanceof Set ? (b.ignore as ReadonlySet<Entity>) : null;
    for (const e of [...this.entities.all]) {
      if (e === b.ignore || spared?.has(e) || e.disposed || e.held) continue;
      const { center, half } = e.getBox();
      const away = center.subtract(b.point);
      const gap = Math.max(0, away.length() - Math.min(half.x, half.y, half.z));
      if (gap > b.radius) continue;
      const near = 1 - (gap / b.radius) * (1 - RIM);
      if (away.lengthSquared() < 1e-3) away.set(0, 1, 0);
      away.normalize();
      const speed = push * near * Math.min(1.5, (60 / e.mass) ** 0.6);
      const velocity = away.scaleInPlace(speed);
      // A little lift keeps bodies from being ground into the floor.
      velocity.y += Math.abs(speed) * 0.35;
      this.hit(e, b.damage * near, velocity);
    }
    if (b.hurtsPlayer) {
      const away = this.player.position.subtract(b.point);
      const gap = Math.max(0, away.length() - this.player.radius);
      if (gap < b.radius) {
        const near = clamp01(1 - (gap / b.radius) * (1 - RIM));
        this.player.hurt(b.hurtsPlayer * near, away.normalize().scaleInPlace(8 * near));
      }
    }
  }
}

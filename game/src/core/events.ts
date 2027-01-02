import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Entity } from '../entities/Entity';

export interface ImpactEvent {
  a: Entity;
  /** Undefined when `a` hit static world geometry. */
  b: Entity | undefined;
  point: Vector3;
  normal: Vector3;
  /** Closing speed along the contact normal, m/s. */
  speed: number;
  /** Reduced mass x closing speed, kg m/s. */
  impulse: number;
  damageA: number;
  damageB: number;
  /** True if either body was thrown by the player and has not settled yet. */
  thrown: boolean;
}

export type BlastColor = 'fire' | 'gravity' | 'dust';

export interface GameEvents {
  grab: { entity: Entity };
  /** `target` is where the reticle was. */
  throw: { entity: Entity; others: readonly Entity[]; velocity: Vector3; target: Vector3; speed: number; swing: number };
  /** A lifted enemy lost its grip on a post. */
  yank: { entity: Entity; point: Vector3 };
  blast: { point: Vector3; radius: number; color: BlastColor };
  /** A heavy foot or body came down. */
  thud: { point: Vector3; strength: number };
  gate: { point: Vector3 };
  /** Burst was tapped. */
  shove: { point: Vector3; direction: Vector3 };
  /** Singularity began or ended. */
  singularity: { on: boolean; point: Vector3 };
  /** A train is about to come through. */
  train: { x: number; at?: Vector3 };
  /** An enemy fired. */
  shot: { point: Vector3; heavy: boolean };
  /** A mark on the ground: something will land there. `memory` if it has happened to the player before. */
  warning: { point: Vector3; memory: boolean };
  /** The player lost health. */
  hurt: { amount: number };
  dodge: { point: Vector3 };
  jump: { point: Vector3 };
  /** The player came down; `speed` is how fast. */
  land: { point: Vector3; speed: number };
  impact: ImpactEvent;
  /** `entity` is undefined for the player, who is not a physics entity. */
  death: { kind: 'player' | 'enemy' | 'prop'; entity: Entity | undefined };
}

type Handler<T> = (payload: T) => void;

export class EventBus<Events extends object> {
  private readonly handlers = new Map<keyof Events, Set<Handler<never>>>();

  on<K extends keyof Events>(type: K, handler: Handler<Events[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const handler of [...set]) (handler as Handler<Events[K]>)(payload);
  }
}

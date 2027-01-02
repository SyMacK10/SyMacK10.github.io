import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Beams } from '../combat/Beams';
import type { Blasts } from '../combat/Blasts';
import type { Bolts } from '../combat/Bolts';
import type { Fields } from '../combat/Fields';
import type { Ground } from '../combat/Ground';
import type { CameraRig } from '../camera/CameraRig';
import type { EventBus, GameEvents } from '../core/events';
import type { Tuning } from '../core/tuning';
import type { Entity } from '../entities/Entity';
import type { EntityWorld } from '../entities/EntityWorld';
import type { Player } from '../entities/Player';
import type { Projectiles } from '../entities/Projectiles';
import type { InputManager } from '../input/InputManager';
import { SLOT_ACTIONS } from '../input/bindings';
import type { ModifierId } from '../modifiers/Modifiers';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PostDef } from '../world/LevelDef';

/** Everything an ability may use. New abilities get the same access without new wiring. */
export interface AbilityContext {
  player: Player;
  camera: CameraRig;
  entities: EntityWorld;
  physics: PhysicsWorld;
  tuning: Tuning;
  events: EventBus<GameEvents>;
  projectiles: Projectiles;
  blasts: Blasts;
  beams: Beams;
  /** Places where time crawls. */
  lulls: Fields;
  ground: Ground;
  bolts: Bolts;
  /** Powers do not work where the player is. */
  readonly blocked: boolean;
  has(id: ModifierId): boolean;
  spawnProp(type: string, position: Vector3): Entity;
  hit(entity: Entity, damage: number): void;
  /** What the view is locked on to, if anything. */
  readonly locked: Entity | null;
  /** Things in this level that a lifted agent can hold on to. */
  readonly posts: readonly PostDef[];
}

export interface Ability {
  readonly id: string;
  /** Needs no power, and so works where powers do not. */
  readonly bare?: boolean;
  /** 0 to 1 while it recovers; 1 when it can be used. */
  readonly ready: number;
  /** Being used right now. */
  readonly active: boolean;
  /** The slot's action was pressed. */
  press(): void;
  /** The slot's action was let go. */
  release(): void;
  /** Every simulated step, pressed or not. */
  update(dt: number): void;
  /** Stop at once without side effects: room reset, slot swap. */
  cancel(): void;
}

export class AbilitySlots {
  /** Suppressed as of the latest step. */
  blocked = false;
  private readonly slots: (Ability | null)[] = SLOT_ACTIONS.map(() => null);

  get count(): number {
    return this.slots.length;
  }

  get(index: number): Ability | null {
    return this.slots[index] ?? null;
  }

  equip(index: number, ability: Ability | null): void {
    if (index < 0 || index >= this.slots.length) throw new RangeError(`No ability slot ${index}`);
    this.slots[index]?.cancel();
    this.slots[index] = ability;
  }

  /** With `blocked`, no power works: whatever was going on stops, and presses are lost. */
  update(dt: number, input: InputManager, blocked = false): void {
    if (blocked) {
      if (!this.blocked) for (const ability of this.slots) if (!ability?.bare) ability?.cancel();
    }
    this.blocked = blocked;
    this.slots.forEach((ability, i) => {
      if (!ability || (blocked && !ability.bare)) return;
      const action = SLOT_ACTIONS[i];
      const pressed = input.pressed(action);
      const released = input.released(action);
      if (pressed && released && input.isHeld(action)) {
        // Let go and pressed again within one step.
        ability.release();
        ability.press();
      } else {
        if (pressed) ability.press();
        if (released) ability.release();
      }
      ability.update(dt);
    });
  }

  cancelAll(): void {
    for (const ability of this.slots) ability?.cancel();
  }
}

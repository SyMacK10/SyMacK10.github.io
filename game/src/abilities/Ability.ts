import type { CameraRig } from '../camera/CameraRig';
import type { EventBus, GameEvents } from '../core/events';
import type { Tuning } from '../core/tuning';
import type { EntityWorld } from '../entities/EntityWorld';
import type { Player } from '../entities/Player';
import type { InputManager } from '../input/InputManager';
import { SLOT_ACTIONS } from '../input/bindings';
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
  /** Things in this level that a lifted agent can hold on to. */
  readonly posts: readonly PostDef[];
}

export interface Ability {
  readonly id: string;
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

  update(dt: number, input: InputManager): void {
    this.slots.forEach((ability, i) => {
      if (!ability) return;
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

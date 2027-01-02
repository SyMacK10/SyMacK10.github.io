import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import { Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { ELEMENTS, type Attunement } from './Attunement';
import { onFloor, unleash } from './CastAbility';

const LASTS = 6.5;
const EVERY = 0.3;
const RANGE = 32;
/** Charge per second and per takedown. */
const FILL = 1 / 55;
const PER_KILL = 0.06;
const SIZE = 0.8;
/** Water first, or the lightning has nothing to run through. */
const ORDER = [1, 2, 0];

/** The whole block at once: everything the three can do, on whoever is there. */
export class CataclysmAbility implements Ability {
  readonly id = 'cataclysm';
  private charge = 1;
  private left = 0;
  private wait = 0;
  private turn = 0;
  private readonly at = new Vector3();

  constructor(
    private readonly ctx: AbilityContext,
    private readonly element: Attunement,
  ) {
    ctx.events.on('death', ({ kind }) => {
      if (kind === 'enemy' && !this.active) this.charge = clamp01(this.charge + PER_KILL);
    });
  }

  get ready(): number {
    return this.active ? this.left / LASTS : this.charge;
  }

  get active(): boolean {
    return this.left > 0;
  }

  press(): void {
    if (this.active || this.charge < 1) return;
    this.charge = 0;
    this.left = LASTS;
    this.wait = this.turn = 0;
    this.ctx.player.look.cast();
    this.ctx.events.emit('cataclysm', { point: this.ctx.player.position.clone() });
  }

  release(): void {}

  cancel(): void {
    this.left = 0;
  }

  refill(): void {
    this.charge = 1;
  }

  update(dt: number): void {
    if (!this.active) {
      this.charge = clamp01(this.charge + FILL * dt);
      return;
    }
    this.left -= dt;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = EVERY;
    const step = this.turn++ % 3;
    // All three in the same place, one upon the other.
    if (step === 0 && !this.aim()) return;
    unleash(this.ctx, ELEMENTS[ORDER[step] % this.element.known], this.at, SIZE);
  }

  /** Someone out there, or else anywhere ahead. */
  private aim(): boolean {
    const { player, camera, entities, physics } = this.ctx;
    const eye = player.position.add(new Vector3(0, 1.5, 0));
    const there = [...entities.all].filter((e) => e.kind === 'enemy' && e.alive && !e.held && Vector3.Distance(e.position, player.position) < RANGE && !physics.raycast(eye, e.center, Layer.World));
    const one = there[Math.floor(Math.random() * there.length)];
    const a = Math.random() * 1.6 - 0.8 + camera.yaw;
    const d = 7 + Math.random() * 12;
    const spot = one ? one.center : player.position.add(new Vector3(Math.sin(a) * d, 1, Math.cos(a) * d));
    const wall = physics.raycast(eye, spot, Layer.World);
    const floor = onFloor(this.ctx, wall?.point ?? spot, eye);
    if (floor) this.at.copyFrom(floor);
    return floor !== null;
  }
}

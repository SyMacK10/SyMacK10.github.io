import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import { Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { aimPoint } from './targeting';

/** Let go sooner than this and it was a tap. */
const TAP = 0.2;
/** The world's pace while it is held. */
const SLOW = 0.22;
/** Seconds of it that there are, and how fast they come back. */
const LASTS = 4.5;
const BACK = 1 / 9;
const BREATH = 0.8;
const PER_KILL = 0.3;
const FIELD = { cost: 0.4, radius: 6.5, seconds: 6, range: 26, pace: 0.14 };
const COLLAPSE = { radius: 7, damage: 75, push: -9 };

interface Lull {
  at: Vector3;
  floor: number;
  left: number;
}

/** Hold it and the world slows down around the player. Tap it, and time crawls in one place. */
export class TempoAbility implements Ability {
  readonly id = 'tempo';
  /** The world's pace as far as this goes. */
  world = 1;
  readonly lulls: Lull[] = [];
  private meter = 1;
  private down = -1;
  private rest = 0;

  constructor(private readonly ctx: AbilityContext) {
    ctx.events.on('death', ({ kind }) => {
      if (kind === 'enemy' && ctx.has('overtime')) this.meter = clamp01(this.meter + PER_KILL);
    });
  }

  get ready(): number {
    return this.meter;
  }

  get active(): boolean {
    return this.world < 1;
  }

  /** There is enough left for a field. */
  get enough(): boolean {
    return this.meter >= FIELD.cost;
  }

  press(): void {
    this.down = 0;
    if (this.meter > 0.05) this.slow(true);
  }

  release(): void {
    if (this.down >= 0 && this.down < TAP && this.enough) this.place();
    this.down = -1;
    this.slow(false);
  }

  cancel(): void {
    this.down = -1;
    this.slow(false);
  }

  /** What was set down goes with the place. */
  clear(): void {
    for (const lull of this.lulls) this.ctx.lulls.drop(lull);
    this.lulls.length = 0;
    this.meter = 1;
  }

  /** How fast time runs at a point, compared with elsewhere. */
  paceAt(p: Vector3): number {
    return this.lulls.length > 0 && this.ctx.lulls.covers(p) ? FIELD.pace : 1;
  }

  update(dt: number): void {
    if (this.down >= 0) this.down += dt;
    if (this.active) {
      this.meter = Math.max(0, this.meter - dt / LASTS);
      this.rest = BREATH;
      if (this.meter === 0) this.slow(false);
    } else {
      this.rest -= dt;
      if (this.rest <= 0) this.meter = clamp01(this.meter + BACK * dt);
    }
    this.fade(dt * this.ctx.player.world);
  }

  private slow(on: boolean): void {
    if (on === this.active) return;
    this.world = on ? SLOW : 1;
    this.ctx.events.emit('tempo', { on });
  }

  private place(): void {
    const { player, physics, events } = this.ctx;
    this.meter -= FIELD.cost;
    this.rest = BREATH;
    const at = aimPoint(this.ctx, player.position);
    const to = at.subtract(player.position);
    if (to.length() > FIELD.range) at.copyFrom(player.position).addInPlace(to.normalize().scaleInPlace(FIELD.range));
    // Short of the wall, and standing on the floor.
    at.addInPlace(at.subtract(player.position).normalize().scaleInPlace(-0.3));
    const floor = physics.raycast(at, at.add(new Vector3(0, -12, 0)), Layer.World)?.point.y ?? at.y - 1;
    at.y = Math.max(floor + 0.9, Math.min(at.y, floor + 3.5));
    this.lulls.push({ at, floor, left: FIELD.seconds });
    events.emit('lull', { point: at.clone(), radius: FIELD.radius });
    player.look.cast();
  }

  private fade(dt: number): void {
    const { lulls, blasts, has } = this.ctx;
    for (let i = this.lulls.length - 1; i >= 0; i--) {
      const lull = this.lulls[i];
      lull.left -= dt;
      lulls.set(lull, lull.at, lull.floor, lull.left > 0 ? FIELD.radius : 0);
      if (lull.left > 0) continue;
      if (has('collapse')) blasts.add({ point: lull.at, ...COLLAPSE, color: 'time' });
      this.lulls.splice(i, 1);
    }
  }
}

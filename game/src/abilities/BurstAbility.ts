import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { GRAVITY, Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import type { GrabAbility } from './GrabAbility';
import { holdVelocity } from './holdSpring';
import { solveLaunch } from './launch';

/** Let go sooner than this and it was a tap. */
const TAP = 0.2;
const FULL_CHARGE = 2.6;
const LONGEST = 5;
const SHOVE = { range: 7, cos: 0.55, speed: 17, lift: 5, cooldown: 0.75, damage: 12, heaviest: 260 };
const RING = { radius: [4.5, 8.5], damage: [40, 120], push: [13, 20], cooldown: 1.8, again: 0.55 };
const DEBRIS = { count: 6, dug: 4, range: 7, heaviest: 65, radius: 1.75, spin: 3.2, shell: 2.3, reach: 14 };
const NEAR_ALPHA = 0.35;
const SPIKE = { damage: 55, power: 0.3 };

/** Tap to shove. Hold for a shell of debris that stops shots, and let it go as a ring blast. */
export class BurstAbility implements Ability {
  readonly id = 'burst';
  readonly debris: Entity[] = [];
  /** Seconds the button has been down; below 0 when it is not. */
  private down = -1;
  private cooldown = 0;
  private cooldownFrom = 1;
  private turn = 0;
  private readonly at = new Vector3();
  private readonly v = new Vector3();

  constructor(
    private readonly ctx: AbilityContext,
    private readonly grab: GrabAbility,
  ) {
    ctx.events.on('death', ({ entity }) => {
      const i = entity ? this.debris.indexOf(entity) : -1;
      if (i >= 0) this.debris.splice(i, 1);
    });
  }

  get ready(): number {
    return 1 - clamp01(this.cooldown / this.cooldownFrom);
  }

  get active(): boolean {
    return this.down >= TAP;
  }

  get charge(): number {
    return clamp01((this.down - TAP) / FULL_CHARGE);
  }

  press(): void {
    if (this.cooldown <= 0) this.down = 0;
  }

  release(): void {
    if (this.down < 0) return;
    if (this.down < TAP) this.shove();
    else if (this.ctx.has('spike') && this.grab.held) this.spike(this.grab.held);
    else this.ring();
    this.down = -1;
  }

  cancel(): void {
    this.down = -1;
    this.drop();
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.down < 0) return;
    const before = this.down;
    this.down += dt;
    if (this.down < TAP) return;
    if (before < TAP) this.dig();
    this.orbit(dt);
    if (this.debris.length > 0) {
      this.ctx.projectiles.absorb(this.ctx.player.position, DEBRIS.shell, this.ctx.has('mirror'));
    }
    if (this.down > LONGEST) this.release();
  }

  private rest(seconds: number): void {
    this.cooldown = this.cooldownFrom = seconds;
  }

  private shove(): void {
    const { player, camera, entities, events, physics } = this.ctx;
    this.rest(SHOVE.cooldown);
    const pull = this.ctx.has('undertow');
    const from = player.position.clone();
    events.emit('shove', { point: from, direction: camera.forward.clone() });
    player.look.cast();
    const range = pull ? SHOVE.range * 1.7 : SHOVE.range;
    for (const e of [...entities.all]) {
      if (e.disposed || e.held || !e.liftable || !Number.isFinite(e.mass) || e.mass > SHOVE.heaviest) continue;
      if (pull && e.kind === 'prop') continue;
      const to = e.center.subtract(from);
      const distance = to.length();
      if (distance > range || distance < 0.01) continue;
      to.scaleInPlace(1 / distance);
      if (distance > 1.8 && Vector3.Dot(to, camera.forward) < SHOVE.cos) continue;
      if (physics.raycast(from, e.center, Layer.World)) continue;
      const share = Math.min(1, (90 / e.mass) ** 0.5);
      const velocity = pull
        ? to.scale(-Math.max(3, distance * 1.7)).addInPlaceFromFloats(0, 4.5, 0)
        : new Vector3(camera.forward.x, 0, camera.forward.z).addInPlace(to).normalize().scaleInPlace(SHOVE.speed * share);
      if (!pull) velocity.y = Math.max(velocity.y, 0) + SHOVE.lift * share;
      if (e instanceof Enemy) e.tumble();
      e.launch(velocity, Vector3.Zero(), 0);
      if (e.kind === 'enemy') this.ctx.hit(e, SHOVE.damage);
    }
  }

  /** Loose objects first; the rest is torn out of the ground. */
  private dig(): void {
    const { player, entities } = this.ctx;
    const near = [...entities.all]
      .filter((e) => e.kind === 'prop' && e.grabbable && e.liftable && !e.held && !e.thrown && e.mass <= DEBRIS.heaviest && !e.type.endsWith('Shield'))
      .map((e) => ({ e, d: Vector3.Distance(e.position, player.position) }))
      .filter(({ d }) => d < DEBRIS.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, DEBRIS.count);
    for (const { e } of near) this.debris.push(e);
    while (this.debris.length < DEBRIS.dug) {
      const a = (this.debris.length / DEBRIS.dug) * Math.PI * 2;
      const p = player.position.add(new Vector3(Math.cos(a) * DEBRIS.radius, -0.5, Math.sin(a) * DEBRIS.radius));
      this.debris.push(this.ctx.spawnProp('rubble', p));
    }
    for (const e of this.debris) e.onGrabbed();
  }

  private orbit(dt: number): void {
    const { player } = this.ctx;
    this.turn += DEBRIS.spin * dt * (1 + this.charge);
    this.debris.forEach((e, i) => {
      const a = this.turn + (i / this.debris.length) * Math.PI * 2;
      this.at.set(Math.cos(a) * DEBRIS.radius, (i % 2 ? 0.55 : -0.15) + Math.sin(a * 2) * 0.12, Math.sin(a) * DEBRIS.radius).addInPlace(player.position);
      holdVelocity(e.position, e.velocity(), this.at, player.velocity, 13, 40, dt, this.v);
      e.body.setLinearVelocity(this.v);
      // Pieces on the near side would hide the player and the reticle.
      const near = Vector3.Dot(e.position.subtract(player.position), this.ctx.camera.forward) < 0;
      e.view.setAlpha(near ? NEAR_ALPHA : 1);
    });
  }

  /** Let go of all of it. */
  private drop(): Entity[] {
    const all = this.debris.splice(0).filter((e) => !e.disposed);
    for (const e of all) {
      e.view.setAlpha(1);
      e.onReleased();
    }
    return all;
  }

  private ring(): void {
    const { player, blasts } = this.ctx;
    const k = this.charge;
    const mix = ([a, b]: number[]) => a + (b - a) * k;
    this.rest(RING.cooldown);
    const thrown = new Set(this.debris);
    const blast = { point: player.position, radius: mix(RING.radius), damage: mix(RING.damage), push: mix(RING.push), color: 'gravity' as const, ignore: thrown };
    blasts.add(blast);
    if (this.ctx.has('aftershock')) blasts.add({ ...blast, radius: blast.radius * 1.15, delay: RING.again });
    this.scatter();
  }

  /** Each piece goes for an enemy of its own, or straight out. */
  private scatter(): void {
    const { player, entities, physics } = this.ctx;
    const targets = [...entities.all].filter(
      (e) => e.kind === 'enemy' && e.alive && Vector3.Distance(e.position, player.position) < DEBRIS.reach && !physics.raycast(player.position, e.center, Layer.World),
    );
    this.drop().forEach((e, i) => {
      const out = e.position.subtract(player.position);
      out.y = 0;
      const target = targets[i % Math.max(1, targets.length)]?.center ?? e.position.add(out.normalize().scaleInPlace(12));
      this.sling(e, target);
    });
  }

  private spike(held: Entity): void {
    this.rest(SHOVE.cooldown);
    const n = this.debris.length;
    for (const e of this.drop()) {
      if (e.type === 'rubble') this.ctx.hit(e, Infinity);
      else this.sling(e, held.center);
    }
    this.ctx.events.emit('yank', { entity: held, point: held.center.clone() });
    if (held.kind === 'enemy') this.ctx.hit(held, SPIKE.damage * n);
    else held.power += SPIKE.power * n;
  }

  private sling(e: Entity, target: Vector3): void {
    const launch = solveLaunch({
      from: e.position,
      target,
      weight: e.mass,
      force: this.ctx.tuning.get('launchForce') * 0.9,
      gravity: GRAVITY,
      swingDirection: Vector3.ZeroReadOnly,
      swingAmount: 0,
      swingBonus: 0,
    });
    e.launch(launch.velocity, launch.curve, launch.duration);
  }
}

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01 } from '../core/math';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import { GRAVITY } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { holdVelocity } from './holdSpring';
import { solveLaunch } from './launch';
import { aimPoint } from './targeting';

const DURATION = 7;
/** Charge per second and per takedown. */
const FILL = 1 / 50;
const PER_KILL = 0.06;
const MOST = 14;
const REACH = 8;
const DEPTH = 9;
const POWER = 1.6;

/** Fly, and let everything near the reticle fall towards one point. Press again to launch the lot. */
export class SingularityAbility implements Ability {
  readonly id = 'singularity';
  readonly caught: Entity[] = [];
  readonly center = new Vector3();
  private charge = 1;
  private left = 0;
  private spin = 0;
  private readonly at = new Vector3();
  private readonly v = new Vector3();

  constructor(private readonly ctx: AbilityContext) {
    ctx.events.on('death', ({ kind, entity }) => {
      if (kind === 'enemy' && this.left <= 0) this.charge = clamp01(this.charge + PER_KILL);
      const i = entity ? this.caught.indexOf(entity) : -1;
      if (i >= 0) this.caught.splice(i, 1);
    });
  }

  get ready(): number {
    return this.left > 0 ? this.left / DURATION : this.charge;
  }

  get active(): boolean {
    return this.left > 0;
  }

  press(): void {
    if (this.left > 0) this.finish(true);
    else if (this.charge >= 1) this.begin();
  }

  release(): void {}

  cancel(): void {
    if (this.left > 0) this.finish(false);
  }

  update(dt: number): void {
    if (this.left <= 0) {
      this.charge = clamp01(this.charge + FILL * dt);
      return;
    }
    this.left -= dt;
    if (this.left <= 0) {
      this.finish(true);
      return;
    }
    const { camera, player } = this.ctx;
    const depth = Vector3.Dot(player.position.subtract(camera.position), camera.forward) + DEPTH;
    this.center.copyFrom(camera.forward).scaleInPlace(depth).addInPlace(camera.position);
    this.center.y = Math.max(this.center.y, 1.5);
    this.collect();
    this.swirl(dt);
  }

  private begin(): void {
    const { player, events } = this.ctx;
    this.left = DURATION;
    this.charge = 0;
    player.flying = true;
    events.emit('singularity', { on: true, point: player.position.clone() });
  }

  private collect(): void {
    for (const e of this.ctx.entities.all) {
      if (this.caught.length >= MOST) return;
      if (e.held || e.disposed || e.thrown || !e.grabbable || !e.liftable || e instanceof Warden) continue;
      if (Vector3.Distance(e.position, this.center) > REACH + e.getBox().half.length() * 0.5) continue;
      e.onGrabbed();
      this.caught.push(e);
    }
  }

  private swirl(dt: number): void {
    this.spin += dt * 1.9;
    this.caught.forEach((e, i) => {
      const a = this.spin + i * 2.4;
      const { half } = e.getBox();
      const r = 0.6 + Math.sqrt(i) * 1.05 + half.length() * 0.35;
      this.at.set(Math.cos(a) * r, Math.sin(i * 1.7 + this.spin * 0.7) * r * 0.5, Math.sin(a) * r).addInPlace(this.center);
      holdVelocity(e.position, e.velocity(), this.at, this.ctx.player.velocity, e.mass > 1000 ? 2.6 : 5, 30, dt, this.v);
      e.body.setLinearVelocity(this.v);
    });
  }

  private finish(launch: boolean): void {
    const { player, camera, events, tuning } = this.ctx;
    this.left = 0;
    player.flying = false;
    const caught = this.caught.splice(0);
    const target = aimPoint(this.ctx, camera.position.add(camera.forward.scale(DEPTH + 6)));
    for (const e of caught) {
      if (e.disposed) continue;
      e.onReleased();
      if (!launch) continue;
      const l = solveLaunch({
        from: e.position,
        target,
        weight: e.mass,
        force: tuning.get('launchForce') * 1.15,
        gravity: GRAVITY,
        swingDirection: Vector3.ZeroReadOnly,
        swingAmount: 0,
        swingBonus: 0,
      });
      e.launch(l.velocity, l.curve, l.duration);
      e.power = POWER;
      if (e instanceof Enemy) e.tumble();
    }
    events.emit('singularity', { on: false, point: this.center.clone() });
  }
}

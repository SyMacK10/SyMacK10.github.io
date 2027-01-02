import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { damp, rayBox } from '../core/math';
import type { PlayerDef } from '../data';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import { GRAVITY, Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { Cling } from './Cling';
import { followRate, holdVelocity } from './holdSpring';
import { solveLaunch } from './launch';
import { aimPoint, findNearestToReticle } from './targeting';
import { TearLoose } from './TearLoose';

const GHOST_ALPHA = 0.3;
const STUCK_SHARE = 0.25;
/** A held body stuck behind something for this long is dropped. */
const STUCK_TIME = 1;
const STUCK_DISTANCE = 3;
/** With more than one hand, whatever is this close to the first body comes along. */
const HANDFUL_RANGE = 5;

export class GrabAbility implements Ability {
  readonly id = 'grab';
  readonly ready = 1;
  /** Body under the outline, if any. */
  target: Entity | null = null;
  held: Entity | null = null;
  /** Lifted together with `held`, one on each side of it. */
  readonly others: Entity[] = [];
  /** Heaviest body that can be lifted, and how many at once. Both grow with the tier. */
  maxLift = 170;
  hands = 1;

  /** Seconds the current body has been held. */
  heldFor = 0;
  readonly cling: Cling;
  readonly tear: TearLoose;

  private alpha = 1;
  private stuck = 0;
  private readonly anchor = new Vector3();
  private readonly beside = new Vector3();
  private readonly velocity = new Vector3();

  constructor(
    private readonly ctx: AbilityContext,
    private readonly def: PlayerDef['grab'],
  ) {
    this.cling = new Cling(ctx);
    this.tear = new TearLoose(ctx);
    ctx.events.on('death', ({ entity }) => {
      if (!entity) return;
      if (entity === this.held) this.cancel();
      else if (this.others.includes(entity)) this.letGoOther(entity);
    });
  }

  get active(): boolean {
    return this.held !== null || this.tear.target !== null;
  }

  canLift(entity: Entity): boolean {
    return entity.weight !== undefined && entity.weight <= this.maxLift && entity.liftable;
  }

  press(): void {
    if (this.held) return;
    this.findTarget();
    const entity = this.target;
    if (!entity || !this.canLift(entity)) return;
    if (entity instanceof Warden && !entity.loose) {
      this.tear.begin(entity);
      return;
    }
    this.setTarget(null);
    this.held = entity;
    this.alpha = 1;
    this.stuck = 0;
    this.heldFor = 0;
    const clings = entity.clings;
    entity.onGrabbed();
    this.cling.begin(entity, clings);
    entity.view.setOutline('held');
    this.gather(entity);
    this.ctx.player.carrying = true;
    this.ctx.events.emit('grab', { entity });
  }

  release(): void {
    this.tear.end();
    const entity = this.held;
    if (!entity || entity.weight === undefined) return;
    const { camera, events } = this.ctx;
    const swing = camera.swing;
    const target = aimPoint(this.ctx, entity.position, entity);
    const { partner, stuck } = this.cling;
    const others = [...this.others];
    const launch = this.solve(entity, target);
    this.letGo();
    // Still hanging on to a post: most of the force goes into the post.
    const share = stuck ? STUCK_SHARE : 1;
    const velocity = launch.velocity.scaleInPlace(share);
    entity.launch(velocity, launch.curve.scaleInPlace(share), launch.duration);
    partner?.launch(velocity, launch.curve, launch.duration);
    for (const other of others) {
      const own = this.solve(other, target);
      other.launch(own.velocity, own.curve, own.duration);
    }
    if (partner) others.push(partner);
    events.emit('throw', { entity, others, velocity, target, speed: launch.speed * share, swing: swing.amount });
  }

  cancel(): void {
    this.tear.end();
    this.setTarget(null);
    if (this.held) this.letGo();
  }

  update(dt: number): void {
    if (this.held?.disposed) {
      this.held = null;
      this.cling.end();
      this.dropOthers();
    }
    for (const other of [...this.others]) if (other.disposed) this.others.splice(this.others.indexOf(other), 1);
    if (!this.held) {
      this.ctx.player.carrying = this.tear.target !== null;
      if (!this.tear.update(dt)) this.findTarget();
      return;
    }
    this.heldFor += dt;
    this.carry(this.held, dt);
  }

  private solve(entity: Entity, target: Vector3) {
    const { camera, tuning } = this.ctx;
    const swing = camera.swing;
    return solveLaunch({
      from: entity.position,
      target,
      weight: entity.mass,
      force: tuning.get('launchForce'),
      gravity: GRAVITY,
      swingDirection: swing.direction,
      swingAmount: swing.amount,
      swingBonus: tuning.get('swingBonus'),
    });
  }

  /** Fill the other hands with whatever is nearest to the first body: enemies before furniture. */
  private gather(first: Entity): void {
    if (this.hands < 2 || first instanceof Warden) return;
    const near = [...this.ctx.entities.all]
      .filter((e) => e !== first && !e.held && !e.thrown && this.canLift(e) && !(e instanceof Warden))
      .map((e) => ({ e, d: Vector3.Distance(e.position, first.position) + (e.kind === 'enemy' ? -1.5 : 0) }))
      .filter(({ d }) => d < HANDFUL_RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.hands - 1);
    for (const { e } of near) {
      e.onGrabbed();
      e.view.setOutline('held');
      this.others.push(e);
    }
  }

  private carry(entity: Entity, dt: number): void {
    const { camera, player } = this.ctx;
    const box = entity.getBox();
    const size = Math.max(box.half.x, box.half.y, box.half.z);
    const reach = this.def.holdDistance + size;
    // On the reticle ray, measured from the player's depth so camera distance does not matter.
    const depth = Vector3.Dot(player.position.subtract(camera.position), camera.forward) + reach;
    camera.forward.scaleToRef(depth, this.anchor).addInPlace(camera.position);
    this.anchor.y -= this.def.holdDrop;
    this.cling.update(dt, entity, this.anchor);

    const current = entity.velocity();
    this.follow(entity, this.anchor, dt);
    const lagging = Vector3.Distance(entity.position, this.anchor) > STUCK_DISTANCE;
    this.stuck = lagging && current.length() < 1.5 ? this.stuck + dt : 0;
    if (this.stuck > STUCK_TIME) {
      this.cancel();
      return;
    }
    this.others.forEach((other, i) => {
      const { half } = other.getBox();
      const side = (i % 2 ? 1 : -1) * (size * 0.8 + Math.max(half.x, half.y, half.z) * 0.8 + 0.5);
      this.beside.set(Math.cos(camera.yaw) * side, -0.2, -Math.sin(camera.yaw) * side).addInPlace(this.anchor);
      this.follow(other, this.beside, dt);
    });

    const blocksReticle = rayBox(camera.position, camera.forward, box, 0.15) !== null;
    this.alpha += ((blocksReticle ? GHOST_ALPHA : 1) - this.alpha) * damp(14, dt);
    entity.view.setAlpha(this.alpha);
  }

  private follow(entity: Entity, to: Vector3, dt: number): void {
    const { player, tuning } = this.ctx;
    const rate = Math.max(this.def.slowest, followRate(entity.weight ?? 0, this.def.followRate, tuning.get('drag')));
    holdVelocity(entity.position, entity.velocity(), to, player.velocity, rate, this.def.maxHoldSpeed, dt, this.velocity);
    entity.body.setLinearVelocity(this.velocity);
  }

  private letGo(): void {
    const { held } = this;
    this.held = null;
    this.ctx.player.carrying = false;
    this.cling.end();
    this.dropOthers();
    if (!held) return;
    held.view.setAlpha(1);
    held.view.setOutline('none');
    held.onReleased();
  }

  private dropOthers(): void {
    for (const other of [...this.others]) this.letGoOther(other);
  }

  private letGoOther(other: Entity): void {
    this.others.splice(this.others.indexOf(other), 1);
    if (other.disposed) return;
    other.view.setOutline('none');
    other.onReleased();
  }

  private findTarget(): void {
    const { camera, player, entities, physics, tuning } = this.ctx;
    const query = {
      origin: camera.position,
      direction: camera.forward,
      player: player.position,
      range: tuning.get('grabRange'),
      cone: this.def.coneAngle,
    };
    const loose = [...entities.all].filter((e) => e.grabbable && !e.held);
    // Once the Warden is on its knees, nothing lying about may get in the way of the finisher.
    const kneeling = loose.filter((e) => e instanceof Warden && this.canLift(e));
    const hit = (kneeling.length > 0 ? findNearestToReticle(kneeling, query, physics) : null) ?? findNearestToReticle(loose, query, physics);
    const found = hit?.entity ?? null;
    if (this.ctx.locked && (!found || !this.canLift(found))) this.setTarget(this.nearestLoose() ?? found);
    else this.setTarget(found);
  }

  /** With the view locked on something that cannot be lifted, the reticle is no help in finding a thing to throw at it. */
  private nearestLoose(): Entity | null {
    const { camera, player, entities, physics, tuning } = this.ctx;
    const from = player.position;
    let best: Entity | null = null;
    let least = tuning.get('grabRange');
    for (const e of entities.all) {
      if (e.kind !== 'prop' || !e.grabbable || e.held || !this.canLift(e)) continue;
      const to = e.position.subtract(from);
      // Straight ahead counts for more than off to the side; behind does not count.
      const facing = Vector3.Dot(to, camera.forward) / Math.max(0.01, to.length());
      if (facing < 0.2) continue;
      const far = to.length() * (1.6 - 0.6 * facing);
      if (far >= least || physics.raycast(camera.position, e.getBox().center, Layer.World)) continue;
      best = e;
      least = far;
    }
    return best;
  }

  private setTarget(entity: Entity | null): void {
    if (this.target !== entity && this.target && !this.target.disposed) this.target.view.setOutline('none');
    this.target = entity;
    entity?.view.setOutline(this.canLift(entity) ? 'ready' : 'heavy');
  }
}

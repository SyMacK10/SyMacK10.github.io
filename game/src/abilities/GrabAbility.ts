import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { damp, rayBox } from '../core/math';
import type { PlayerDef } from '../data';
import type { Entity } from '../entities/Entity';
import { GRAVITY, Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { Cling } from './Cling';
import { followRate, holdVelocity } from './holdSpring';
import { solveLaunch } from './launch';
import { findNearestToReticle } from './targeting';

/** Where the reticle points when it is over nothing. */
const OPEN_AIM_DISTANCE = 45;
const GHOST_ALPHA = 0.3;
const STUCK_SHARE = 0.25;
const AIMABLE = Layer.World | Layer.Post | Layer.Prop | Layer.Enemy | Layer.Guard | Layer.Giant;
/** A held body stuck behind something for this long is dropped. */
const STUCK_TIME = 1;
const STUCK_DISTANCE = 3;

export class GrabAbility implements Ability {
  readonly id = 'grab';
  /** Body under the outline, if any. */
  target: Entity | null = null;
  held: Entity | null = null;

  /** Seconds the current body has been held. */
  heldFor = 0;
  readonly cling: Cling;

  private alpha = 1;
  private stuck = 0;
  private readonly anchor = new Vector3();
  private readonly velocity = new Vector3();

  constructor(
    private readonly ctx: AbilityContext,
    private readonly def: PlayerDef['grab'],
  ) {
    this.cling = new Cling(ctx);
    ctx.events.on('death', ({ entity }) => {
      if (entity && entity === this.held) this.cancel();
    });
  }

  canLift(entity: Entity): boolean {
    return entity.weight !== undefined && entity.weight <= this.def.maxLiftWeight;
  }

  press(): void {
    if (this.held) return;
    this.findTarget();
    const entity = this.target;
    if (!entity || !this.canLift(entity)) return;
    this.setTarget(null);
    this.held = entity;
    this.alpha = 1;
    this.stuck = 0;
    this.heldFor = 0;
    const clings = entity.clings;
    entity.onGrabbed();
    this.cling.begin(entity, clings);
    entity.view.setOutline('held');
    this.ctx.player.carrying = true;
    this.ctx.events.emit('grab', { entity });
  }

  release(): void {
    const entity = this.held;
    if (!entity || entity.weight === undefined) return;
    const { camera, tuning, events } = this.ctx;
    const swing = camera.swing;
    const target = this.aimPoint(entity);
    const { partner, stuck } = this.cling;
    const launch = solveLaunch({
      from: entity.position,
      target,
      weight: entity.weight,
      force: tuning.get('launchForce'),
      gravity: GRAVITY,
      swingDirection: swing.direction,
      swingAmount: swing.amount,
      swingBonus: tuning.get('swingBonus'),
    });
    this.letGo();
    // Still hanging on to a post: most of the force goes into the post.
    const share = stuck ? STUCK_SHARE : 1;
    const velocity = launch.velocity.scaleInPlace(share);
    entity.launch(velocity, launch.curve.scaleInPlace(share), launch.duration);
    partner?.launch(velocity, launch.curve, launch.duration);
    events.emit('throw', { entity, velocity, target, speed: launch.speed * share, swing: swing.amount });
  }

  cancel(): void {
    this.setTarget(null);
    if (this.held) this.letGo();
  }

  update(dt: number): void {
    if (this.held?.disposed) {
      this.held = null;
      this.cling.end();
    }
    if (!this.held) {
      this.ctx.player.carrying = false;
      this.findTarget();
      return;
    }
    this.heldFor += dt;
    this.carry(this.held, dt);
  }

  private carry(entity: Entity, dt: number): void {
    const { camera, player, tuning } = this.ctx;
    const box = entity.getBox();
    const reach = this.def.holdDistance + Math.max(box.half.x, box.half.y, box.half.z);
    // On the reticle ray, measured from the player's depth so camera distance does not matter.
    const depth = Vector3.Dot(player.position.subtract(camera.position), camera.forward) + reach;
    camera.forward.scaleToRef(depth, this.anchor).addInPlace(camera.position);
    this.anchor.y -= this.def.holdDrop;
    this.cling.update(dt, entity, this.anchor);

    const rate = followRate(entity.weight ?? 0, this.def.followRate, tuning.get('drag'));
    const current = entity.velocity();
    holdVelocity(entity.position, current, this.anchor, player.velocity, rate, this.def.maxHoldSpeed, dt, this.velocity);

    const lagging = Vector3.Distance(entity.position, this.anchor) > STUCK_DISTANCE;
    this.stuck = lagging && current.length() < 1.5 ? this.stuck + dt : 0;
    if (this.stuck > STUCK_TIME) {
      this.cancel();
      return;
    }
    entity.body.setLinearVelocity(this.velocity);

    const blocksReticle = rayBox(camera.position, camera.forward, box, 0.15) !== null;
    this.alpha += ((blocksReticle ? GHOST_ALPHA : 1) - this.alpha) * damp(14, dt);
    entity.view.setAlpha(this.alpha);
  }

  private letGo(): void {
    const { held } = this;
    this.held = null;
    this.ctx.player.carrying = false;
    this.cling.end();
    if (!held) return;
    held.view.setAlpha(1);
    held.view.setOutline('none');
    held.onReleased();
  }

  private findTarget(): void {
    const { camera, player, entities, physics, tuning } = this.ctx;
    const hit = findNearestToReticle(
      [...entities.all].filter((e) => e.grabbable && !e.held),
      {
        origin: camera.position,
        direction: camera.forward,
        player: player.position,
        range: tuning.get('grabRange'),
        cone: this.def.coneAngle,
      },
      physics,
    );
    this.setTarget(hit?.entity ?? null);
  }

  private setTarget(entity: Entity | null): void {
    if (this.target !== entity && this.target && !this.target.disposed) this.target.view.setOutline('none');
    this.target = entity;
    entity?.view.setOutline(this.canLift(entity) ? 'ready' : 'heavy');
  }

  /** World point under the reticle, ignoring the held body and anything behind it. */
  private aimPoint(held: Entity): Vector3 {
    const { camera, player, physics } = this.ctx;
    const depth = Math.max(0, Vector3.Dot(player.position.subtract(camera.position), camera.forward));
    const from = camera.position.add(camera.forward.scale(depth));
    const far = from.add(camera.forward.scale(OPEN_AIM_DISTANCE));
    const hit = physics.raycast(from, far, AIMABLE, held.body);
    const point = hit?.point ?? far;
    // Something closer than the held body would send the throw backwards; fire straight instead.
    const ahead = Vector3.Dot(point.subtract(held.position), camera.forward);
    return ahead > 0.5 ? point : held.position.add(camera.forward.scale(OPEN_AIM_DISTANCE));
  }
}

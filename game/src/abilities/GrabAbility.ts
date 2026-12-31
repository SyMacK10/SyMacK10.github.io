import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { damp, rayBox } from '../core/math';
import type { PlayerDef } from '../data';
import type { Entity } from '../entities/Entity';
import { GRAVITY, Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { followRate, holdVelocity } from './holdSpring';
import { solveLaunch } from './launch';
import { findNearestToReticle } from './targeting';

/** Where the reticle points when it is over nothing. */
const OPEN_AIM_DISTANCE = 45;
const GHOST_ALPHA = 0.3;
/** A held body stuck behind something for this long is dropped. */
const STUCK_TIME = 1;
const STUCK_DISTANCE = 3;

export class GrabAbility implements Ability {
  readonly id = 'grab';
  /** Body under the outline, if any. */
  target: Entity | null = null;
  held: Entity | null = null;

  private alpha = 1;
  private stuck = 0;
  private readonly anchor = new Vector3();
  private readonly velocity = new Vector3();

  constructor(
    private readonly ctx: AbilityContext,
    private readonly def: PlayerDef['grab'],
  ) {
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
    entity.onGrabbed();
    this.ctx.events.emit('grab', { entity });
  }

  release(): void {
    const entity = this.held;
    if (!entity || entity.weight === undefined) return;
    const { camera, tuning, events } = this.ctx;
    const swing = camera.swing;
    const launch = solveLaunch({
      from: entity.position,
      target: this.aimPoint(entity),
      weight: entity.weight,
      force: tuning.get('launchForce'),
      gravity: GRAVITY,
      swingDirection: swing.direction,
      swingAmount: swing.amount,
      swingBonus: tuning.get('swingBonus'),
    });
    this.letGo();
    entity.launch(launch.velocity, launch.curve, launch.duration);
    events.emit('throw', { entity, velocity: launch.velocity, speed: launch.speed, swing: swing.amount });
  }

  cancel(): void {
    this.setTarget(null);
    if (this.held) this.letGo();
  }

  update(dt: number): void {
    if (this.held?.disposed) this.held = null;
    if (!this.held) {
      this.findTarget();
      return;
    }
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
    this.held?.view.setAlpha(1);
    this.held?.onReleased();
    this.held = null;
  }

  private findTarget(): void {
    const { camera, player, entities, physics, tuning } = this.ctx;
    const hit = findNearestToReticle(
      [...entities.all].filter((e) => e.grabbable),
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
    const hit = physics.raycast(from, far, Layer.World | Layer.Prop | Layer.Enemy, held.body);
    const point = hit?.point ?? far;
    // Something closer than the held body would send the throw backwards; fire straight instead.
    const ahead = Vector3.Dot(point.subtract(held.position), camera.forward);
    return ahead > 0.5 ? point : held.position.add(camera.forward.scale(OPEN_AIM_DISTANCE));
  }
}

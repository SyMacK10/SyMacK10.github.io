import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import type { PostDef } from '../world/LevelDef';
import type { AbilityContext } from './Ability';

const PARTNER_RANGE = 2.2;
const POST_RANGE = 1.7;
/** How far a clinging body can be pulled from its post. */
const ARM = 0.9;
/** Pull for this long at one metre of stretch and the grip gives; pull harder and it gives sooner. */
const GRIP = 1.5;
const PARTNER_SPEED = 25;

/**
 * Lifted agents hold on: to a colleague, who then comes along, or to a post, which has to be
 * overcome by pulling away or swinging hard.
 */
export class Cling {
  /** Dragged along by the held body, and thrown with it. */
  partner: Enemy | null = null;
  private post: Vector3 | null = null;
  private grip = 0;

  constructor(private readonly ctx: AbilityContext) {}

  /** True while a post still has the better of the pull. */
  get stuck(): boolean {
    return this.post !== null;
  }

  begin(entity: Entity, clings: boolean): void {
    this.partner = null;
    this.post = null;
    if (!clings) return;
    this.partner = this.findPartner(entity);
    if (this.partner) {
      this.partner.onGrabbed();
      return;
    }
    this.post = this.findPost(entity.position);
    this.grip = GRIP;
  }

  /** Runs each step of a hold. Moves `anchor` back to where the grip allows the body to be. */
  update(dt: number, entity: Entity, anchor: Vector3): void {
    this.drag(dt, entity);
    const { post } = this;
    if (!post) return;
    if (entity instanceof Enemy) entity.reach(post);
    const pull = anchor.subtract(post);
    const stretch = Math.max(0, pull.length() - ARM);
    this.grip -= dt * (stretch + this.ctx.camera.swing.amount * 6);
    if (this.grip <= 0) {
      this.post = null;
      this.ctx.events.emit('yank', { entity, point: post });
      return;
    }
    const strain = 1 - this.grip / GRIP;
    anchor.copyFrom(post).addInPlace(pull.normalize().scaleInPlace(ARM * (0.6 + 0.6 * strain)));
  }

  end(): void {
    const { partner } = this;
    this.partner = null;
    this.post = null;
    if (partner && !partner.disposed) partner.onReleased();
  }

  private drag(dt: number, entity: Entity): void {
    const { partner } = this;
    if (!partner) return;
    if (!partner.alive) {
      this.partner = null;
      if (!partner.disposed) partner.onReleased();
      return;
    }
    const target = entity.position.add(new Vector3(0, -0.95, 0)).addInPlace(this.ctx.camera.forward.scale(0.35));
    const v = target.subtractInPlace(partner.position).scaleInPlace(Math.min(12, 0.5 / dt)).addInPlace(entity.velocity());
    const speed = v.length();
    partner.body.setLinearVelocity(speed > PARTNER_SPEED ? v.scaleInPlace(PARTNER_SPEED / speed) : v);
    partner.reach(entity.center);
  }

  private findPartner(entity: Entity): Enemy | null {
    let best: Enemy | null = null;
    let nearest = PARTNER_RANGE;
    for (const e of this.ctx.entities.all) {
      if (e === entity || !(e instanceof Enemy) || !e.clings) continue;
      const d = Vector3.Distance(e.position, entity.position);
      if (d < nearest) {
        nearest = d;
        best = e;
      }
    }
    return best;
  }

  private findPost(p: Vector3): Vector3 | null {
    let best: PostDef | null = null;
    let nearest = POST_RANGE;
    for (const post of this.ctx.posts) {
      const d = Math.hypot(post.x - p.x, post.z - p.z);
      if (d < nearest && p.y > post.bottom && p.y < post.top + 1) {
        nearest = d;
        best = post;
      }
    }
    return best && new Vector3(best.x, Math.min(p.y + 0.5, best.top), best.z);
  }
}

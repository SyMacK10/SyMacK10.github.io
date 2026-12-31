import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Enemy, type EnemyContext } from './Enemy';

const SWING_TIME = 0.3;

/** Walks up to the player with a field that switches powers off. Has to be hit from outside it. */
export class Suppressor extends Enemy {
  private cooldown = 0.5;
  private swing = 0;

  /** The field protects its wearer too, as long as they stand. */
  override get liftable(): boolean {
    return this.state !== 'stand' && this.state !== 'rise';
  }

  override think(dt: number, ctx: EnemyContext): void {
    super.think(dt, ctx);
    const on = this.state === 'stand' && !this.held;
    ctx.fields.set(this, this.position, this.position.y - this.def.height / 2, on ? (this.def.field ?? 6) : 0);
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    const { bashRange = 2.2, bashWindup = 0.6, bashCooldown = 1.8, preferredRange } = this.def;
    const range = this.rangeTo(ctx.player);
    this.cooldown -= dt;
    this.swing = Math.max(0, this.swing - dt);
    if (this.windup > 0) {
      this.wish.setAll(0);
      this.steer(dt, this.faceYaw);
      this.windup -= dt;
      if (this.windup <= 0) this.bash(ctx, range);
      return;
    }
    if (range > Math.min(preferredRange, bashRange * 0.8) || !this.seesPlayer) this.approach(dt, ctx);
    else {
      this.wish.setAll(0);
      this.steer(dt, this.faceYaw);
    }
    if (this.cooldown <= 0 && range < bashRange && Math.abs(ctx.player.position.y - this.position.y) < 1.5) {
      this.windup = bashWindup;
      this.cooldown = bashCooldown + bashWindup;
    }
  }

  protected override animate(): void {
    super.animate();
    if (this.swing > 0) this.look?.animator.overlay('bash');
    else this.look?.animator.overlay(null);
  }

  private bash(ctx: EnemyContext, range: number): void {
    const { bashRange = 2.2, bashDamage = 12, bashKnock = 9 } = this.def;
    this.swing = SWING_TIME;
    this.look?.animator.overlay('bash', { restart: true });
    if (range > bashRange + 0.5 || this.bearing() > 0.8) return;
    ctx.player.hurt(bashDamage, new Vector3(Math.sin(this.faceYaw), 0.25, Math.cos(this.faceYaw)).scaleInPlace(bashKnock));
  }
}

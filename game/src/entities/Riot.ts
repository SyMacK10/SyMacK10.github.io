import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Enemy, type EnemyContext, type EnemyParts } from './Enemy';

const SWING_TIME = 0.3;

/** Walks up behind a shield and bashes. Slow to turn, so its back is there for the taking. */
export class Riot extends Enemy {
  private cooldown = 0.5;
  private swing = 0;
  private armed = false;

  constructor(parts: EnemyParts) {
    super(parts);
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    if (!this.armed) {
      this.armed = true;
      if (this.def.shield) this.shield = ctx.arm(this, this.def.shield);
    }
    const { bashRange = 2.4, bashWindup = 0.5, bashCooldown = 1.5, preferredRange } = this.def;
    const range = this.rangeTo(ctx.player);
    this.cooldown -= dt;
    this.swing = Math.max(0, this.swing - dt);
    if (this.windup > 0) {
      this.wish.setAll(0);
      this.steer(dt, this.faceYaw);
      this.windup -= dt;
      if (this.windup <= 0) this.bash(ctx, range);
    } else if (range > preferredRange || !this.seesPlayer) {
      this.approach(dt, ctx);
    } else {
      this.wish.setAll(0);
      this.steer(dt, this.faceYaw);
    }
    const inReach = range < bashRange && Math.abs(ctx.player.position.y - this.position.y) < 1.5;
    if (this.windup <= 0 && this.cooldown <= 0 && inReach && this.bearing() < 0.5) {
      this.windup = bashWindup;
      this.cooldown = bashCooldown + bashWindup;
    }
    this.carryShield();
  }

  protected override animate(): void {
    super.animate();
    if (this.swing > 0) this.look?.animator.overlay('bash');
    else if (this.shield) this.look?.animator.overlay('block', { loop: true });
    else this.look?.animator.overlay(null);
  }

  private bash(ctx: EnemyContext, range: number): void {
    const { bashRange = 2.4, bashDamage = 10, bashKnock = 8 } = this.def;
    this.swing = SWING_TIME;
    this.look?.animator.overlay('bash', { restart: true });
    if (range > bashRange + 0.5 || this.bearing() > 0.8) return;
    const away = new Vector3(Math.sin(this.faceYaw), 0.25, Math.cos(this.faceYaw));
    ctx.player.hurt(bashDamage, away.scaleInPlace(bashKnock));
  }

  private carryShield(): void {
    const { shield } = this;
    if (!shield) return;
    const yaw = this.yaw();
    // Drawn back before the blow, thrust forward with it.
    const reach = 0.6 + (this.windup > 0 ? -0.12 : this.swing > 0 ? 0.55 * Math.sin((this.swing / SWING_TIME) * Math.PI) : 0);
    const at = new Vector3(Math.sin(yaw) * reach, -0.12, Math.cos(yaw) * reach).addInPlace(this.position);
    shield.follow(at, Quaternion.RotationYawPitchRoll(yaw, 0, 0));
  }
}

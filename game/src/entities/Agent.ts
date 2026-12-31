import { Enemy, type EnemyContext, type EnemyParts } from './Enemy';

/** Keeps its distance and shoots. Also the most common thing to throw. */
export class Agent extends Enemy {
  private cooldown: number;
  private strafe = Math.random() < 0.5 ? -1 : 1;
  private strafeTimer = 0;

  constructor(parts: EnemyParts) {
    super(parts);
    this.cooldown = (parts.def.shotCooldown ?? 1) * (0.5 + Math.random());
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    const { def } = this;
    const range = this.rangeTo(ctx.player);
    if (this.windup > 0) {
      // Plant the feet to shoot: the pause is the player's cue to dodge.
      this.wish.setAll(0);
      this.steer(dt, this.faceYaw);
    } else if (this.seesPlayer && range < def.preferredRange) {
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeTimer = 1 + Math.random() * 2;
        this.strafe = -this.strafe;
      }
      const { x, z } = ctx.player.position;
      const side = (0.5 * this.strafe) / (range || 1);
      this.wish.set((z - this.position.z) * side, 0, -(x - this.position.x) * side);
      this.steer(dt, this.faceYaw);
    } else {
      this.approach(dt, ctx);
    }
    this.shoot(dt, ctx, range);
  }

  protected override animate(): void {
    super.animate();
    if (this.windup > 0) this.look?.animator.overlay('aim', { loop: true });
  }

  protected override onDown(): void {
    super.onDown();
    this.cooldown = Math.max(this.cooldown, 0.6);
  }

  private shoot(dt: number, ctx: EnemyContext, range: number): void {
    const { shotCooldown = 1, shotWindup = 0.4, shootRange = 20 } = this.def;
    if (this.windup > 0) {
      this.windup -= dt;
      if (this.windup > 0) return;
      this.cooldown = shotCooldown * (0.75 + Math.random() * 0.5);
      this.fire(ctx);
      this.look?.animator.overlay('shoot', { restart: true });
      return;
    }
    this.cooldown -= dt;
    if (this.cooldown <= 0 && this.seesPlayer && range < shootRange && ctx.requestShot()) this.windup = shotWindup;
  }
}

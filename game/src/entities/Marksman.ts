import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Layer } from '../physics/PhysicsWorld';
import { Enemy, type EnemyContext, type EnemyParts } from './Enemy';
import type { Entity } from './Entity';

/** For the last part of the wind-up the line no longer follows: this is when to move. */
const LOCKED = 0.42;
const REACH = 90;
const WIDTH = 0.22;
const SHOT_TIME = 0.12;
/** Out of sight for this long, it goes looking for a better spot. */
const PATIENCE = 5;
const STOPS = Layer.World | Layer.Post | Layer.Prop | Layer.Held;

/** Stands far off and draws a line on the player before one hard shot. Whatever stands in the line takes it. */
export class Marksman extends Enemy {
  private cooldown: number;
  private blind = 0;
  private flash = 0;
  private readonly aim = new Vector3(0, 0, 1);
  private readonly end = new Vector3();

  constructor(parts: EnemyParts) {
    super(parts);
    this.cooldown = (parts.def.shotCooldown ?? 3) * (0.4 + Math.random() * 0.6);
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    const { shotWindup = 1.5, shotCooldown = 3, shootRange = 60, preferredRange } = this.def;
    const range = this.rangeTo(ctx.player);
    this.blind = this.seesPlayer ? 0 : this.blind + dt;
    if (this.windup <= 0 && (this.blind > PATIENCE || (range > preferredRange * 1.6 && !this.seesPlayer))) this.approach(dt, ctx);
    else {
      this.wish.setAll(0);
      this.steer(dt, this.windup > 0 ? Math.atan2(this.aim.x, this.aim.z) : this.faceYaw);
    }

    const from = this.eye();
    if (this.flash > 0) {
      this.flash -= dt;
      ctx.beams.show(from, this.end, 0.16 * (this.flash / SHOT_TIME), 'shot');
    }
    if (this.windup <= 0) {
      this.cooldown -= dt;
      if (this.cooldown <= 0 && this.seesPlayer && range < shootRange) this.windup = shotWindup;
      return;
    }
    this.windup -= dt;
    const locked = this.windup < LOCKED;
    if (!locked) ctx.player.position.subtractToRef(from, this.aim).normalize();
    const hit = this.physics.raycast(from, from.add(this.aim.scale(REACH)), STOPS);
    this.end.copyFrom(hit?.point ?? from.add(this.aim.scale(REACH)));
    ctx.beams.show(from, this.end, locked ? 0.09 : 0.03, 'aim');
    if (this.windup > 0) return;
    this.cooldown = shotCooldown * (0.8 + Math.random() * 0.5);
    this.flash = SHOT_TIME;
    ctx.crack(from);
    this.look?.animator.overlay('shoot', { restart: true });
    this.shoot(ctx, from, hit?.body ? this.physics.owners.get(hit.body) : undefined);
  }

  protected override animate(): void {
    super.animate();
    if (this.windup > 0) this.look?.animator.overlay('aim', { loop: true });
  }

  protected override onDown(): void {
    super.onDown();
    this.cooldown = Math.max(this.cooldown, 1.2);
  }

  private shoot(ctx: EnemyContext, from: Vector3, struck: Entity | undefined): void {
    const { shotDamage = 30 } = this.def;
    const { player } = ctx;
    const to = player.position.subtract(from);
    const along = Vector3.Dot(to, this.aim);
    const reach = Vector3.Distance(from, this.end);
    if (along > 0 && along < reach + player.radius) {
      const miss = this.aim.scale(along).subtractInPlace(to);
      if (Math.hypot(miss.x, miss.z) < player.radius + WIDTH && Math.abs(miss.y) < player.halfHeight + 0.1) {
        player.hurt(shotDamage, new Vector3(this.aim.x, 0.2, this.aim.z).scaleInPlace(6));
        return;
      }
    }
    if (struck) ctx.hit(struck, shotDamage * 2);
  }
}

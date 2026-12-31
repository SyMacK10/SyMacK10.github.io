import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Enemy, type EnemyContext, type EnemyParts } from './Enemy';

export type CaptainMove = 'advance' | 'chargeWindup' | 'charge' | 'slamWindup' | 'slam' | 'volleyWindup' | 'volley' | 'stagger' | 'rest';

const HIT_REACH = 0.7;
/** Losing this share of its speed in one step means the charge met something solid. */
const CRASH = 0.45;
const SLAM_TIME = 0.35;

/**
 * District 1's boss. Its shield covers the front and cannot be pulled loose while it stands firm.
 * A charge into something solid, or enough hits on the shield, staggers it: then the shield comes off.
 */
export class Captain extends Enemy {
  move: CaptainMove = 'advance';
  private readonly boss: NonNullable<EnemyParts['def']['boss']>;
  private timer2 = 1.5;
  private armTimer = 0;
  private callTimer = 5;
  private shots = 0;
  private armed = false;
  private last: CaptainMove = 'advance';
  private readonly heading = new Vector3();
  private hasHit = false;

  constructor(parts: EnemyParts) {
    super(parts);
    if (!parts.def.boss) throw new Error(`"${parts.type}" has no boss stats`);
    this.boss = parts.def.boss;
  }

  get staggered(): boolean {
    return this.move === 'stagger';
  }

  /** One lucky throw should not end the fight. */
  override damage(amount: number): boolean {
    // Infinity is a request to end it outright.
    if (Number.isFinite(amount)) amount = Math.min(amount * (this.staggered ? 1.4 : 1), this.boss.maxHit);
    return super.damage(amount);
  }

  override onShieldLost(): void {
    super.onShieldLost();
    this.armTimer = this.boss.guardTime;
    if (this.state === 'stand' && !this.staggered) this.stagger();
  }

  stagger(): void {
    if (this.state !== 'stand') return;
    this.enter('stagger', this.boss.staggerTime);
    this.shield?.setFirm(false);
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    const { boss, wish } = this;
    if (!this.armed) {
      this.armed = true;
      this.rearm(ctx);
    }
    const range = this.rangeTo(ctx.player);
    this.timer2 -= dt;
    this.callTimer -= dt;
    if (this.callTimer <= 0 && !this.staggered) {
      this.callTimer = ctx.call(boss.callCount, boss.callBelow) ? boss.callEvery : 3;
    }

    wish.setAll(0);
    switch (this.move) {
      case 'advance':
        if (range > this.def.preferredRange) this.approach(dt, ctx);
        else this.steer(dt, this.faceYaw);
        if (!this.shield) {
          this.armTimer -= dt;
          if (this.armTimer <= 0) this.rearm(ctx);
        }
        if (this.timer2 <= 0) this.choose(range);
        break;
      case 'chargeWindup':
        this.steer(dt, this.faceYaw);
        if (this.timer2 <= 0) {
          const yaw = this.yaw();
          this.heading.set(Math.sin(yaw), 0, Math.cos(yaw));
          this.hasHit = false;
          this.enter('charge', boss.chargeTime);
        }
        break;
      case 'charge':
        this.charge(ctx, range);
        break;
      case 'slamWindup':
        this.steer(dt, this.faceYaw);
        if (this.timer2 <= 0) this.enter('slam', SLAM_TIME);
        break;
      case 'volleyWindup':
        this.steer(dt, this.faceYaw);
        if (this.timer2 <= 0) {
          this.shots = boss.volleyShots;
          this.enter('volley', 0);
        }
        break;
      case 'volley':
        this.steer(dt, this.faceYaw);
        if (this.timer2 <= 0) {
          this.timer2 = boss.volleyGap;
          this.fire(ctx);
          if (--this.shots <= 0) this.enter('rest', boss.rest);
        }
        break;
      default: // Slam follow-through, stagger and rest: stand still.
        this.steer(dt, this.move === 'stagger' ? this.yaw() : this.faceYaw);
        if (this.timer2 <= 0) {
          this.shield?.setFirm(true);
          this.enter(this.move === 'slam' ? 'rest' : 'advance', this.move === 'slam' ? boss.rest : 0.8 + Math.random());
        }
    }
    this.windup = this.move.endsWith('Windup') ? 1 : 0;
    if (this.move === 'slamWindup' && !this.hasHit) {
      this.hasHit = true;
      this.slam(ctx);
    }
    this.carryShield();
  }

  protected override animate(): void {
    const a = this.look?.animator;
    if (!a) return;
    switch (this.move) {
      case 'slamWindup':
      case 'slam':
        a.overlay(null);
        a.play('slam', { loop: false, speed: 0.9 });
        return;
      case 'stagger':
        a.overlay(null);
        a.play('hit', { speed: 0.45 });
        return;
      case 'volley':
      case 'volleyWindup':
        super.animate();
        a.overlay('aim', { loop: true });
        return;
      default:
        super.animate();
        if (this.shield) a.overlay('block', { loop: true });
        else a.overlay(null);
    }
  }

  private enter(move: CaptainMove, seconds: number): void {
    this.last = this.move === 'advance' ? move : this.last;
    this.move = move;
    this.timer2 = seconds;
  }

  private choose(range: number): void {
    const { boss } = this;
    if (range < boss.slamRadius && this.last !== 'slamWindup') {
      this.hasHit = false;
      this.enter('slamWindup', boss.slamWindup);
    } else if (this.seesPlayer && range > 6 && (this.last !== 'chargeWindup' || Math.random() < 0.4)) {
      this.enter('chargeWindup', boss.chargeWindup);
    } else if (this.seesPlayer) this.enter('volleyWindup', boss.volleyWindup);
    else this.timer2 = 0.5;
  }

  private charge(ctx: EnemyContext, range: number): void {
    const { boss, heading } = this;
    const v = this.velocity(this.v);
    const along = v.x * heading.x + v.z * heading.z;
    const running = boss.chargeTime - this.timer2;
    if (running > 0.15 && along < boss.chargeSpeed * (1 - CRASH)) {
      ctx.thud(this.position, 0.9);
      this.stagger();
      return;
    }
    v.x = heading.x * boss.chargeSpeed;
    v.z = heading.z * boss.chargeSpeed;
    this.body.setLinearVelocity(v);
    this.turn(Math.atan2(heading.x, heading.z));
    if (!this.hasHit && range < this.def.radius + ctx.player.radius + HIT_REACH) {
      this.hasHit = true;
      if (Math.abs(ctx.player.position.y - this.position.y) < this.def.height / 2 + 0.3) {
        ctx.player.hurt(boss.chargeDamage, heading.scale(13).addInPlaceFromFloats(0, 5, 0));
      }
    }
    if (this.timer2 <= 0) this.enter('rest', boss.rest);
  }

  /** The ring shows where it lands; being off the ground at that moment is enough to avoid it. */
  private slam(ctx: EnemyContext): void {
    const { boss } = this;
    const ground = this.position.add(new Vector3(0, -this.def.height / 2, 0));
    ctx.telegraphs.add(ground, boss.slamRadius, boss.slamWindup, () => {
      if (!this.alive || this.state !== 'stand' || this.staggered) return;
      ctx.thud(ground, 1);
      const away = ctx.player.position.subtract(ground);
      const height = away.y - ctx.player.halfHeight;
      away.y = 0;
      if (away.length() > boss.slamRadius || height > 0.55) return;
      ctx.player.hurt(boss.slamDamage, away.normalize().scaleInPlace(9).addInPlaceFromFloats(0, 6, 0));
    });
  }

  private rearm(ctx: EnemyContext): void {
    if (!this.def.shield) return;
    this.shield = ctx.arm(this, this.def.shield);
    this.shield.setFirm(true);
  }

  private carryShield(): void {
    const { shield } = this;
    if (!shield) return;
    const yaw = this.yaw();
    // Lowered while staggered: the opening the player is waiting for.
    const low = this.staggered;
    const reach = this.move === 'charge' ? 1.25 : 1.05;
    const at = new Vector3(Math.sin(yaw) * reach, low ? -0.35 : -0.1, Math.cos(yaw) * reach).addInPlace(this.position);
    shield.follow(at, Quaternion.RotationYawPitchRoll(yaw, low ? 0.45 : 0, 0));
  }
}

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { CommanderStats } from '../data';
import { Boss } from './Boss';
import { dropShell } from './Controller';
import type { EnemyContext, EnemyParts } from './Enemy';

export type CommanderMove = 'advance' | 'pulse' | 'barrage' | 'rest' | 'hot';

/**
 * District 3's boss. Powers do not work near it, so it is fought from outside its field.
 * Enough damage, or a container on the head, overheats the field: then it is wide open.
 */
export class Commander extends Boss {
  move: CommanderMove = 'advance';
  private readonly boss: CommanderStats;
  private timer3 = 2;
  private callTimer = 6;
  private strain = 0;
  private shells = 0;
  private last: CommanderMove = 'advance';

  constructor(parts: EnemyParts) {
    super(parts);
    this.boss = parts.def.boss as CommanderStats;
  }

  get open(): boolean {
    return this.move === 'hot';
  }

  protected override get weakness(): number {
    return this.open ? this.boss.hotDamage : this.boss.guard;
  }

  override damage(amount: number): boolean {
    const before = this.health;
    const fatal = super.damage(amount);
    if (!this.open && this.alive) {
      // A blow at full strength, such as a container, is enough by itself.
      this.strain += amount > 1000 ? this.boss.strain : before - this.health;
      if (this.strain >= this.boss.strain * this.boss.guard) this.overheat();
    }
    return fatal;
  }

  override think(dt: number, ctx: EnemyContext): void {
    super.think(dt, ctx);
    const on = this.alive && this.state === 'stand' && !this.open;
    ctx.fields.set(this, this.position, this.position.y - this.def.height / 2, on ? (this.def.field ?? 8) : 0);
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    const { boss, wish } = this;
    const range = this.rangeTo(ctx.player);
    this.timer3 -= dt;
    this.callTimer -= dt;
    if (this.callTimer <= 0 && !this.open) this.callTimer = ctx.call(boss.callCount, boss.callBelow) ? boss.callEvery : 3;
    wish.setAll(0);
    switch (this.move) {
      case 'advance':
        if (range > this.def.preferredRange || !this.seesPlayer) this.approach(dt, ctx);
        else this.steer(dt, this.faceYaw);
        if (this.timer3 <= 0) this.choose(ctx, range);
        break;
      case 'barrage':
        this.steer(dt, this.faceYaw);
        if (this.timer3 > 0) break;
        this.timer3 = boss.shellGap;
        dropShell(this, this.physics, ctx, { radius: boss.shellRadius, windup: boss.shellWindup, damage: boss.shellDamage, spread: 1.2 });
        if (--this.shells <= 0) this.enter('rest', boss.rest);
        break;
      default:
        this.steer(dt, this.open ? this.yaw() : this.faceYaw);
        if (this.timer3 > 0) break;
        if (this.open) this.strain = 0;
        this.enter(this.move === 'pulse' ? 'rest' : 'advance', this.move === 'pulse' ? boss.rest : 1.5 + Math.random() * 1.5);
    }
    this.windup = this.move === 'pulse' || this.move === 'barrage' ? 1 : 0;
  }

  protected override animate(): void {
    const a = this.look?.animator;
    if (!a) return;
    if (this.open) {
      a.overlay(null);
      a.play('hit', { speed: 0.45 });
    } else if (this.move === 'pulse') {
      a.overlay(null);
      a.play('slam', { loop: false, speed: 0.8 });
    } else {
      super.animate();
      if (this.move === 'barrage') a.overlay('aim', { loop: true });
      else a.overlay(null);
    }
  }

  private overheat(): void {
    this.enter('hot', this.boss.hotTime);
    this.strain = 0;
  }

  private enter(move: CommanderMove, seconds: number): void {
    if (this.move === 'advance') this.last = move;
    this.move = move;
    this.timer3 = seconds;
  }

  private choose(ctx: EnemyContext, range: number): void {
    const { boss } = this;
    if (range < boss.pulseRadius * 0.9 && this.last !== 'pulse') {
      this.enter('pulse', boss.pulseWindup + 0.25);
      this.pulse(ctx);
      return;
    }
    this.shells = boss.shells;
    this.enter('barrage', 0.5);
  }

  private pulse(ctx: EnemyContext): void {
    const { boss } = this;
    const ground = this.position.add(new Vector3(0, -this.def.height / 2, 0));
    ctx.telegraphs.add(ground, boss.pulseRadius, boss.pulseWindup, () => {
      if (!this.alive || this.move !== 'pulse') return;
      ctx.thud(ground, 1);
      const away = ctx.player.position.subtract(ground);
      const height = away.y - ctx.player.halfHeight;
      away.y = 0;
      if (away.length() > boss.pulseRadius || height > 0.55) return;
      ctx.player.hurt(boss.pulseDamage, away.normalize().scaleInPlace(12).addInPlaceFromFloats(0, 5, 0));
    });
  }
}

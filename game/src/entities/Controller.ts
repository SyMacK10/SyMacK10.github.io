import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp } from '../core/math';
import type { ControllerStats } from '../data';
import { Layer } from '../physics/PhysicsWorld';
import { Boss } from './Boss';
import type { Enemy, EnemyContext, EnemyParts } from './Enemy';

/** A moment between being knocked down and having new drones. */
const RISE_TIME = 1.4;
const MOST_EXTRA = 2;

/**
 * District 2's boss. Floats out of reach behind a shield that its drones keep up.
 * With the last of them gone it drops to the floor, helpless, until it can call more.
 */
export class Controller extends Boss {
  phase: 'up' | 'down' | 'rising' = 'rising';
  /** The drones that hold up the shield. */
  links: Enemy[] = [];
  private readonly boss: ControllerStats;
  private timer3 = 0.5;
  private bombTimer = 3;
  private bombs = 0;
  private falls = 0;
  private time = 0;
  private side = 1;

  constructor(parts: EnemyParts) {
    super(parts);
    this.boss = parts.def.boss as ControllerStats;
  }

  get open(): boolean {
    return this.phase === 'down';
  }

  protected override get weakness(): number {
    return this.open ? 1 : this.boss.shielded;
  }

  protected override fight(dt: number, ctx: EnemyContext): void {
    this.time += dt;
    this.timer3 -= dt;
    this.links = this.links.filter((d) => d.alive);
    if (this.phase === 'down') {
      this.lie(dt);
      return;
    }
    this.body.setGravityFactor(0);
    this.fly(dt, ctx);
    if (this.phase === 'rising') {
      if (this.timer3 <= 0) this.launchDrones(ctx);
      return;
    }
    for (const d of this.links) ctx.beams.show(this.position, d.position, 0.05, 'link');
    if (this.links.length === 0) {
      this.crash(ctx);
      return;
    }
    this.bomb(dt, ctx);
  }

  protected override animate(): void {
    const a = this.look?.animator;
    if (!a) return;
    if (this.phase === 'down') {
      a.overlay(null);
      a.play('hit', { speed: 0.4 });
      return;
    }
    a.play('air');
    a.overlay('carry', { loop: true });
  }

  protected override onDown(): void {
    super.onDown();
    this.body.setGravityFactor(1);
  }

  private launchDrones(ctx: EnemyContext): void {
    this.phase = 'up';
    const n = this.boss.links + Math.min(MOST_EXTRA, this.falls * this.boss.linksMore);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const at = this.position.add(new Vector3(Math.cos(a) * 2.6, -0.5, Math.sin(a) * 2.6));
      this.links.push(ctx.spawn('drone', at));
    }
    ctx.thud(this.position, 0.2);
  }

  private crash(ctx: EnemyContext): void {
    this.phase = 'down';
    this.falls++;
    this.timer3 = this.boss.downTime;
    this.body.setGravityFactor(1);
    this.body.setLinearVelocity(new Vector3(0, -6, 0));
    ctx.thud(this.position, 0.8);
  }

  private lie(dt: number): void {
    this.wish.setAll(0);
    this.steer(dt, this.yaw());
    if (this.timer3 > 0) return;
    this.phase = 'rising';
    this.timer3 = RISE_TIME;
  }

  /** Keeps its distance, drifting round the player just above throwing height. */
  private fly(dt: number, ctx: EnemyContext): void {
    const { def, position } = this;
    const { hover = 4.5, preferredRange } = def;
    const p = ctx.player.position;
    const range = this.rangeTo(ctx.player) || 1;
    const x = (position.x - p.x) / range;
    const z = (position.z - p.z) / range;
    const pull = clamp((preferredRange - range) / 4, -1, 1);
    const v = this.ownVelocity(this.v);
    const wx = (x * pull + z * 0.45 * this.side) * def.moveSpeed;
    const wz = (z * pull - x * 0.45 * this.side) * def.moveSpeed;
    const step = def.acceleration * dt;
    v.x += clamp(wx - v.x, -step, step);
    v.z += clamp(wz - v.z, -step, step);
    const height = hover + Math.sin(this.time * 1.4) * 0.3;
    v.y += clamp(clamp((height - position.y) * 2.5, -4, 4) - v.y, -step * 2, step * 2);
    this.setOwnVelocity(v);
    this.turn(this.faceYaw);
    const ahead = position.add(new Vector3(v.x, 0, v.z).scaleInPlace(0.6));
    if (Math.random() < dt * 5 && this.physics.raycast(position, ahead, Layer.World | Layer.Post)) this.side = -this.side;
  }

  /** A string of bombs, each where the player is at that moment. */
  private bomb(dt: number, ctx: EnemyContext): void {
    const { boss } = this;
    this.bombTimer -= dt;
    this.windup = this.bombs > 0 ? 1 : 0;
    if (this.bombTimer > 0) return;
    if (this.bombs === 0) this.bombs = boss.bombCount;
    this.bombs--;
    this.bombTimer = this.bombs > 0 ? boss.bombGap : boss.bombEvery;
    dropShell(this, this.physics, ctx, { radius: boss.bombRadius, windup: boss.bombWindup, damage: boss.bombDamage, spread: 0.5 });
  }
}

/** Mark the floor under the player and blow it up a little later. */
export function dropShell(
  from: Enemy,
  physics: EnemyParts['physics'],
  ctx: EnemyContext,
  shell: { radius: number; windup: number; damage: number; spread: number },
): void {
  const { seen: position, velocity } = ctx.player;
  const lead = shell.windup * 0.5;
  const jitter = () => (Math.random() - 0.5) * 2 * shell.spread;
  const p = new Vector3(position.x + velocity.x * lead + jitter(), position.y + 0.5, position.z + velocity.z * lead + jitter());
  const floor = physics.raycast(p, p.add(new Vector3(0, -14, 0)), Layer.World)?.point;
  if (!floor) return;
  ctx.telegraphs.add(floor, shell.radius, shell.windup, () => {
    if (!from.alive) return;
    ctx.blasts.add({ point: floor, radius: shell.radius, damage: 45, color: 'fire', hurtsPlayer: shell.damage, ignore: from });
  });
}

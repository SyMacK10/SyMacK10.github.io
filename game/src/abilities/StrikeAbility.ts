import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PROPS } from '../data';
import { Boss } from '../entities/Boss';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import { GRAVITY, Layer } from '../physics/PhysicsWorld';
import type { Ability, AbilityContext } from './Ability';
import { solveLaunch } from './launch';
import { aimPoint, findNearestToReticle } from './targeting';

/** Farthest away that it still goes for someone, and how far off the reticle. */
const RANGE = 9;
const CONE = 0.42;
/** An arm's length, from skin to skin. */
const REACH = 1.25;
const SPEED = 40;
const EVERY = 0.15;
/** Every so many blows one that sends whoever takes it flying. */
const ROW = 5;
const REST = 0.3;
const BLOW = { damage: 27, push: 2.4, daze: 0.5 };
const HEAVY = { damage: 62, push: 15, lift: 4.5, heaviest: 300 };
/** Without any power, where powers do not work. */
const BARE = { share: 0.65, every: 0.3, range: 2.4 };
/** Furniture goes where the reticle is. */
const KICK = { range: 3, heaviest: 170, force: 0.85 };
const ECHO = { after: 0.5, share: 0.5 };
const DEFLECT = 3.2;
const HASTE = 2;
/** What each blow does to a Warden on its knees, of three pulls. */
const REND = 0.13;

/** Quicker than anyone can see: to whoever is at the reticle, and blow upon blow for as long as it is held. */
export class StrikeAbility implements Ability {
  readonly id = 'strike';
  /** Fists are no power. */
  readonly bare = true;
  ready = 1;
  target: Entity | null = null;
  /** Blows so far without a pause. */
  row = 0;
  private down = false;
  private wait = 0;
  private idle = 0;
  private hurry = 0;
  private going: Entity | null = null;
  private last: Entity | null = null;
  private echoes: { entity: Entity; damage: number; left: number }[] = [];
  private owed = new Map<Entity, number>();

  constructor(private readonly ctx: AbilityContext) {
    ctx.events.on('dash', () => {
      if (ctx.has('haste')) this.hurry = HASTE;
    });
    ctx.events.on('timestop', ({ on }) => {
      if (!on) this.collect();
    });
  }

  get active(): boolean {
    return this.down || this.going !== null;
  }

  press(): void {
    this.down = true;
  }

  release(): void {
    this.down = false;
  }

  cancel(): void {
    this.down = false;
    this.going = null;
    this.target = null;
    this.row = 0;
    this.last = null;
    this.echoes = [];
    this.owed.clear();
  }

  update(dt: number): void {
    this.wait -= dt;
    this.hurry = Math.max(0, this.hurry - dt);
    this.idle += dt;
    if (this.idle > 0.9) this.row = 0;
    this.echo(dt);
    this.target = this.find();
    const { going } = this;
    if (going) {
      const there = going.disposed || this.gap(going) < REACH;
      if (!there && this.ctx.player.dashing) return;
      this.ctx.player.stopDash();
      this.going = null;
      if (!going.disposed && this.gap(going) < REACH * 2) this.land(going);
      return;
    }
    if (this.down && this.wait <= 0) this.swing();
  }

  private swing(): void {
    const { player, physics, blocked } = this.ctx;
    const { target } = this;
    const pause = blocked ? BARE.every : this.hurry > 0 ? EVERY / 2 : EVERY;
    this.wait = pause;
    if (!target) {
      this.kick();
      return;
    }
    const gap = this.gap(target);
    if (gap < REACH) {
      this.land(target);
      return;
    }
    const to = target.center.subtract(player.position);
    if (blocked || physics.raycast(player.position, target.center, Layer.World)) return;
    // Rather a little above the ground than along it.
    if (player.grounded && to.y < 0.4) to.y = 0.1;
    player.dash(to.normalize(), SPEED, (gap - REACH * 0.5) / SPEED);
    this.going = target;
  }

  private land(target: Entity): void {
    const { player, events, has, blocked, projectiles } = this.ctx;
    this.idle = 0;
    this.last = target;
    const heavy = ++this.row % ROW === 0;
    if (heavy && !blocked) this.wait = REST * (this.hurry > 0 ? 0.5 : 1);
    const to = target.center.subtract(player.position);
    to.y = 0;
    to.normalize();
    player.look.strike(this.row);
    if (has('deflect')) projectiles.absorb(player.position, DEFLECT, true);
    const damage = (heavy ? HEAVY.damage : BLOW.damage) * (blocked ? BARE.share : 1);
    const point = player.position.add(to.scale(0.9)).addInPlaceFromFloats(0, 0.3, 0);
    events.emit('strike', { entity: target, point, direction: to, heavy });
    if (target instanceof Warden) {
      // Too strong as long as it can move.
      const still = player.world < 1 || this.ctx.lulls.covers(target.center);
      if (still && target.rend(heavy ? REND * 2 : REND)) events.emit('yank', { entity: target, point: target.center.clone() });
      this.hurt(target, damage);
      return;
    }
    if (target instanceof Enemy) {
      const { shield } = target;
      if (shield && Vector3.Dot(ahead(target), to) < -0.3) {
        // Against the shield, until it comes off.
        if (heavy && shield.liftable) shield.detach();
        else this.hurt(shield, damage);
        return;
      }
      if (heavy && target.mass < HEAVY.heaviest && !(target instanceof Boss)) {
        target.tumble();
        target.launch(to.scale(HEAVY.push).addInPlaceFromFloats(0, HEAVY.lift, 0), Vector3.Zero(), 0);
      } else if (target.state === 'stand') {
        target.flinch(BLOW.daze);
        if (!(target instanceof Boss)) target.setOwnVelocity(target.ownVelocity().add(to.scale(BLOW.push)));
      }
    }
    this.hurt(target, damage);
  }

  /** Now, and with the right cards once more later on. */
  private hurt(entity: Entity, damage: number): void {
    const { has, hit, player } = this.ctx;
    if (has('second')) this.echoes.push({ entity, damage: damage * ECHO.share, left: ECHO.after });
    if (has('interest') && player.world === 0) this.owed.set(entity, (this.owed.get(entity) ?? 0) + damage * 0.5);
    hit(entity, damage);
  }

  private echo(dt: number): void {
    if (this.echoes.length === 0) return;
    for (const e of this.echoes) e.left -= dt;
    const due = this.echoes.filter((e) => e.left <= 0);
    this.echoes = this.echoes.filter((e) => e.left > 0);
    for (const { entity, damage } of due) {
      if (entity.disposed || !entity.alive) continue;
      this.ctx.events.emit('strike', { entity, point: entity.center.clone(), direction: new Vector3(0, 1, 0), heavy: false });
      this.ctx.hit(entity, damage);
    }
  }

  /** Time goes on, and everything that was done in between comes at once. */
  private collect(): void {
    for (const [entity, damage] of this.owed) {
      if (entity.disposed || !entity.alive) continue;
      this.ctx.events.emit('blast', { point: entity.center.clone(), radius: 1.6, color: 'time' });
      this.ctx.hit(entity, damage);
    }
    this.owed.clear();
  }

  /** Nobody there: whatever lies at one's feet will do. */
  private kick(): void {
    const { player, camera, entities, tuning, events } = this.ctx;
    player.look.strike(++this.row);
    if (this.ctx.has('deflect')) this.ctx.projectiles.absorb(player.position, DEFLECT, true);
    let best: Entity | null = null;
    let least = KICK.range;
    for (const e of entities.all) {
      if (e.kind !== 'prop' || !e.grabbable || !e.liftable || e.mass > KICK.heaviest || e.held) continue;
      const to = e.center.subtract(player.position);
      if (Vector3.Dot(to, camera.forward) < 0) continue;
      const d = to.length();
      if (d < least) [best, least] = [e, d];
    }
    if (!best) return;
    const target = aimPoint(this.ctx, best.position, best);
    const l = solveLaunch({ from: best.position, target, weight: best.mass, force: tuning.get('launchForce') * KICK.force, gravity: GRAVITY, swingDirection: Vector3.ZeroReadOnly, swingAmount: 0, swingBonus: 0 });
    // Off the floor first, or it would dig in.
    best.onGrabbed();
    best.onReleased();
    best.launch(l.velocity, l.curve, l.duration);
    this.wait = REST;
    events.emit('strike', { entity: best, point: best.center.clone(), direction: camera.forward.clone(), heavy: true });
  }

  private find(): Entity | null {
    const { camera, player, entities, physics, blocked } = this.ctx;
    const range = blocked ? BARE.range : RANGE;
    const worth = [...entities.all].filter((e) => e.alive && !e.held && (e.kind === 'enemy' || PROPS[e.type]?.armoured));
    const hit = findNearestToReticle(worth, { origin: camera.position, direction: camera.forward, player: player.position, range: range + 2, cone: CONE }, physics);
    if (hit && this.gap(hit.entity) < range) return hit.entity;
    // In the middle of it nobody aims: whoever was struck last, or is within reach.
    const { last } = this;
    if (last && last.alive && !last.disposed && this.row > 0 && this.gap(last) < REACH) return last;
    let best: Entity | null = null;
    let least = REACH;
    for (const e of worth) {
      const d = this.gap(e);
      if (d < least && Vector3.Dot(e.center.subtract(player.position), camera.forward) > 0) [best, least] = [e, d];
    }
    return best;
  }

  /** From skin to skin. */
  private gap(e: Entity): number {
    const { player } = this.ctx;
    const { center, half } = e.getBox();
    const flat = Math.max(0, Math.hypot(center.x - player.position.x, center.z - player.position.z) - Math.max(Math.min(half.x, half.z), 0.3) - player.radius);
    const up = Math.max(0, Math.abs(center.y - player.position.y) - half.y - player.halfHeight);
    return Math.hypot(flat, up);
  }
}

const front = new Vector3();
function ahead(e: Entity): Vector3 {
  const q = e.view.mesh.rotationQuaternion;
  front.set(0, 0, 1);
  return q ? front.applyRotationQuaternionInPlace(q) : front;
}

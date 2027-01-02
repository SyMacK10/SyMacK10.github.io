import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { damp } from '../core/math';
import type { EventBus, GameEvents } from '../core/events';
import { PROPS } from '../data';
import { Boss } from '../entities/Boss';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import type { EntityWorld } from '../entities/EntityWorld';
import type { Player } from '../entities/Player';
import { Warden } from '../entities/Warden';
import type { ModifierId } from '../modifiers/Modifiers';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { Beams } from './Beams';
import type { Blasts } from './Blasts';

export type Element = 'fire' | 'water' | 'storm';
/** What lies on the ground: one of the three, or what becomes of two of them. */
export type Lying = Element | 'steam' | 'firestorm';

export interface Patch {
  kind: Lying;
  at: Vector3;
  radius: number;
  want: number;
  left: number;
  age: number;
  /** Seconds for which water carries a charge. */
  live: number;
}

interface Ails {
  burning: number;
  wet: number;
}

const MOST = 26;
const TICK = 0.25;
/** Feet no higher above it than this. */
const DEPTH = 1.7;
const LARGEST: Record<Lying, number> = { fire: 4.6, water: 6.5, storm: 3, steam: 6.5, firestorm: 5.5 };
/** Damage per tick. */
const HURTS: Record<Lying, number> = { fire: 5, water: 0, storm: 4, steam: 0, firestorm: 13 };
const LIVE = { seconds: 3, damage: 9 };
const BURN = { seconds: 3.5, damage: 3.5 };
const WET = 7;
const STEAM = { larger: 1.4, seconds: 7, heal: 9 };
const STORM = { larger: 1.5, seconds: 7, speed: 3.6, range: 22 };
/** A charge jumps this far, from one that is wet to the next, and through water. */
const LINK = { range: 6, far: 9.5, most: 16, damage: 50, daze: 1.3 };
const EMBER = { radius: 4, damage: 80 };
const SLICK = 2.5;
const ARC_TIME = 0.16;

/** Fire, water and charge on the ground, what they do to whoever stands in them, and what they make of each other. */
export class Ground {
  readonly patches: Patch[] = [];
  private readonly ails = new Map<Entity, Ails>();
  private readonly arcs: { from: Vector3; to: Vector3; left: number }[] = [];
  private tick = 0;

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly entities: EntityWorld,
    private readonly player: Player,
    blasts: Blasts,
    private readonly beams: Beams,
    private readonly events: EventBus<GameEvents>,
    private readonly hit: (entity: Entity, damage: number) => void,
    private readonly has: (id: ModifierId) => boolean,
  ) {
    events.on('death', ({ kind, entity }) => {
      if (!entity) return;
      const ails = this.ails.get(entity);
      this.ails.delete(entity);
      if (kind === 'enemy' && ails && ails.burning > 0 && has('ember')) blasts.add({ point: entity.center, ...EMBER, color: 'fire', delay: 0.12, ignore: entity });
    });
  }

  clear(): void {
    this.patches.length = 0;
    this.ails.clear();
    this.arcs.length = 0;
  }

  burning(e: Entity): boolean {
    return (this.ails.get(e)?.burning ?? 0) > 0;
  }

  wet(e: Entity): boolean {
    return (this.ails.get(e)?.wet ?? 0) > 0;
  }

  /** Nobody sees into steam. */
  hides(p: Vector3): boolean {
    return this.patches.some((s) => s.kind === 'steam' && Math.hypot(s.at.x - p.x, s.at.z - p.z) < s.radius && Math.abs(p.y - s.at.y) < 4);
  }

  /** Lay something on the floor below a point. What it touches may not agree with it. */
  add(kind: Lying, above: Vector3, radius: number, seconds: number): Patch | null {
    const floor = this.physics.raycast(above.add(new Vector3(0, 0.3, 0)), above.add(new Vector3(0, -5, 0)), Layer.World)?.point;
    if (!floor) return null;
    if (kind === 'fire' && this.has('wildfire')) [radius, seconds] = [radius * 1.6, seconds * 1.5];
    const near = this.patches.filter((p) => Math.abs(p.at.y - floor.y) < 1 && Math.hypot(p.at.x - floor.x, p.at.z - floor.z) < (p.radius + radius) * 0.8);
    for (const other of near) {
      if (kind === 'storm' && other.kind === 'water') {
        this.shock(other.at);
        return null;
      }
      const steam = (kind === 'fire' && other.kind === 'water') || (kind === 'water' && (other.kind === 'fire' || other.kind === 'firestorm'));
      if (steam) return this.turn(other, 'steam', Math.max(radius, other.want) * STEAM.larger, STEAM.seconds);
      const ablaze = (kind === 'fire' && other.kind === 'storm') || (kind === 'storm' && other.kind === 'fire');
      if (ablaze) return this.turn(other, 'firestorm', Math.max(radius, other.want) * STORM.larger, STORM.seconds);
    }
    const same = near.find((p) => p.kind === kind);
    if (same) {
      // More of the same: it spreads.
      same.want = Math.min(LARGEST[kind], Math.hypot(same.want, radius * 0.7));
      same.left = Math.max(same.left, seconds);
      same.at.addInPlace(floor.subtract(same.at).scaleInPlace(0.25));
      return same;
    }
    const patch: Patch = { kind, at: floor, radius: 0.3, want: Math.min(LARGEST[kind], radius), left: seconds, age: 0, live: 0 };
    this.patches.push(patch);
    if (this.patches.length > MOST) this.patches.shift();
    this.events.emit('splash', { point: floor.clone(), radius: patch.want, kind });
    return patch;
  }

  /** Touch someone with it. */
  afflict(e: Entity, element: Element): void {
    if (e.kind !== 'enemy' || e.disposed || !e.alive) return;
    let ails = this.ails.get(e);
    if (!ails) this.ails.set(e, (ails = { burning: 0, wet: 0 }));
    if (element === 'fire') {
      if (ails.wet > 0) this.hiss(e, ails);
      else ails.burning = BURN.seconds;
    } else if (element === 'water') {
      if (ails.burning > 0) this.hiss(e, ails);
      ails.wet = WET;
    } else if (ails.wet > 0) this.shock(e.center, e);
  }

  /** From one that is wet to the next, and through all the water in between. */
  shock(from: Vector3, first?: Entity): void {
    const far = this.has('conduct');
    const range = far ? LINK.far : LINK.range;
    const met = new Set<Entity | Patch>();
    const queue: { at: Vector3; reach: number }[] = [];
    const take = (e: Entity, at: Vector3) => {
      met.add(e);
      const { center } = e;
      if (e !== first) this.arc(at, center);
      queue.push({ at: center.clone(), reach: range });
      const ails = this.ails.get(e);
      if (ails) ails.wet = 0;
      if (e instanceof Warden && e.rend(1)) this.events.emit('yank', { entity: e, point: center.clone() });
      if (e instanceof Enemy) e.flinch(LINK.daze);
      this.hit(e, LINK.damage);
    };
    if (first) take(first, from);
    else queue.push({ at: from.add(new Vector3(0, 0.1, 0)), reach: range * 0.6 });
    while (queue.length > 0 && met.size < LINK.most) {
      const { at, reach } = queue.shift() as (typeof queue)[number];
      for (const p of this.patches) {
        if (p.kind !== 'water' || met.has(p) || Math.hypot(p.at.x - at.x, p.at.z - at.z) > p.radius + reach * 0.5) continue;
        met.add(p);
        p.live = LIVE.seconds;
        p.left = Math.max(p.left, LIVE.seconds);
        this.arc(at, p.at);
        queue.push({ at: p.at.add(new Vector3(0, 0.1, 0)), reach: p.radius + range * 0.5 });
      }
      for (const e of this.entities.all) {
        if (e.kind !== 'enemy' || !e.alive || e.held || met.has(e) || met.size >= LINK.most) continue;
        if ((!far && !this.wet(e)) || Vector3.Distance(e.center, at) > reach) continue;
        take(e, at);
      }
    }
    this.events.emit('reaction', { kind: 'shock', point: from.clone(), radius: range });
  }

  /** A flash from here to there. */
  arc(from: Vector3, to: Vector3): void {
    this.arcs.push({ from: from.clone(), to: to.clone(), left: ARC_TIME });
  }

  update(dt: number): void {
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i];
      p.age += dt;
      p.left -= dt;
      p.live = Math.max(0, p.live - dt);
      p.radius += ((p.left > 0 ? p.want : 0) - p.radius) * damp(p.left > 0 ? 7 : 4, dt);
      if (p.kind === 'firestorm') this.roam(p, dt);
      if (p.left <= 0 && p.radius < 0.2) this.patches.splice(i, 1);
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.left -= dt;
      if (a.left <= 0) this.arcs.splice(i, 1);
      else this.draw(a.from, a.to, a.left / ARC_TIME);
    }
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = TICK;
    this.touch();
    this.suffer();
  }

  /** Whoever stands in it. */
  private touch(): void {
    if (this.patches.length === 0) return;
    for (const e of [...this.entities.all]) {
      const loose = e.kind === 'prop' && PROPS[e.type]?.blast !== undefined;
      if (e.disposed || !e.alive || e.held || !(loose || e.kind === 'enemy')) continue;
      const { center, half } = e.getBox();
      for (const p of this.patches) {
        if (Math.hypot(p.at.x - center.x, p.at.z - center.z) > p.radius + 0.3 || Math.abs(center.y - half.y - p.at.y) > DEPTH) continue;
        this.affect(e, p);
        if (e.disposed || !e.alive) break;
      }
    }
    if (this.has('bath') && this.hides(this.player.position)) this.player.heal(STEAM.heal * TICK);
  }

  private affect(e: Entity, p: Patch): void {
    const who = e instanceof Enemy ? e : null;
    switch (p.kind) {
      case 'fire':
        this.afflict(e, 'fire');
        break;
      case 'water': {
        const v = e.ownVelocity();
        if (who?.active && this.has('slick') && !(who instanceof Boss) && e.mass < 250 && Math.hypot(v.x, v.z) > SLICK) who.tumble();
        this.afflict(e, 'water');
        if (p.live <= 0) return;
        who?.flinch(0.5);
        this.hit(e, LIVE.damage);
        return;
      }
      case 'storm':
        who?.flinch(0.6);
        this.afflict(e, 'storm');
        break;
      case 'steam':
        who?.blind(0.6);
        return;
      default:
        this.afflict(e, 'fire');
    }
    if (e.alive) this.hit(e, HURTS[p.kind]);
  }

  /** Those that burn go on burning. */
  private suffer(): void {
    for (const [e, ails] of [...this.ails]) {
      if (e.disposed || !e.alive) {
        this.ails.delete(e);
        continue;
      }
      if (ails.burning > 0) {
        ails.burning -= TICK * e.pace;
        this.hit(e, BURN.damage * e.pace);
      }
      ails.wet -= TICK * e.pace;
      if (ails.burning <= 0 && ails.wet <= 0) this.ails.delete(e);
    }
  }

  private hiss(e: Entity, ails: Ails): void {
    ails.burning = ails.wet = 0;
    this.events.emit('reaction', { kind: 'steam', point: e.center.clone(), radius: 1.2 });
  }

  private turn(patch: Patch, kind: 'steam' | 'firestorm', radius: number, seconds: number): Patch {
    Object.assign(patch, { kind, want: Math.min(LARGEST[kind], radius), left: seconds, live: 0, age: 0 });
    this.events.emit('reaction', { kind, point: patch.at.clone(), radius: patch.want });
    return patch;
  }

  /** It goes looking for someone. */
  private roam(p: Patch, dt: number): void {
    let best: Entity | null = null;
    let least = STORM.range;
    for (const e of this.entities.all) {
      if (e.kind !== 'enemy' || !e.alive) continue;
      const d = Math.hypot(e.position.x - p.at.x, e.position.z - p.at.z);
      if (d < least) [best, least] = [e, d];
    }
    if (!best || least < 0.6) return;
    const step = (STORM.speed * dt) / least;
    const to = new Vector3(p.at.x + (best.position.x - p.at.x) * step, p.at.y, p.at.z + (best.position.z - p.at.z) * step);
    const eye = new Vector3(0, 0.7, 0);
    if (!this.physics.raycast(p.at.add(eye), to.add(eye), Layer.World)) p.at.copyFrom(to);
  }

  /** Not straight, and never twice the same. */
  private draw(from: Vector3, to: Vector3, strength: number): void {
    const length = Vector3.Distance(from, to);
    const n = Math.max(2, Math.min(7, Math.round(length / 1.3)));
    const off = Math.min(0.55, length * 0.12);
    const r = () => (Math.random() - 0.5) * 2 * off;
    let last = from;
    for (let i = 1; i <= n; i++) {
      const next = Vector3.Lerp(from, to, i / n);
      if (i < n) next.addInPlaceFromFloats(r(), r(), r());
      this.beams.show(last, next, 0.03 + 0.06 * strength, 'arc');
      last = next;
    }
  }
}

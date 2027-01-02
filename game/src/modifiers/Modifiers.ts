import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { solveLaunch } from '../abilities/launch';
import { MODIFIERS, type ModifierDef } from '../data';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import type { Game } from '../Game';
import { GRAVITY, Layer } from '../physics/PhysicsWorld';

export type ModifierId =
  | 'crush' | 'volatile' | 'ricochet' | 'echo' | 'well' | 'hang' | 'slip' | 'soak'
  | 'siphon' | 'bowl' | 'reflect' | 'cool'
  | 'meteor' | 'boomerang' | 'shatter' | 'spike' | 'aftershock' | 'mirror' | 'undertow' | 'tow'
  | 'wind' | 'updraft' | 'breaker' | 'blink'
  | 'haste' | 'deflect' | 'second' | 'interest' | 'overtime' | 'collapse' | 'devil' | 'rewind'
  | 'twin' | 'rain' | 'ember' | 'wildfire' | 'conduct' | 'bath' | 'slick' | 'trail';

const CRUSH_TIME = 1.5;
const CRUSH = { radius: 5, damage: 120 };
const VOLATILE = { radius: 4, damage: 85 };
const RICOCHET_RANGE = 14;
const ECHO_RANGE = 10;
const ECHO_WEIGHT = 95;
const WELL_RANGE = 6.5;
const WELL_WEIGHT = 100;
const HANG_FALL = 1.8;
const SLIP = { boost: 1.65, time: 1.6 };
const SOAK = { range: 2.4, power: 0.3, max: 3 };
const SIPHON = 5;
const METEOR = { radius: 4.5, damage: 100 };
const SHATTER = { radius: 4.5, damage: 70 };
const TOW = { range: 2, weight: 100, share: 0.85 };
const WIND = { radius: 10, damage: 60, health: 35 };
const BREAKER = 15;
const BLINK = { time: 0.9, speed: 0.35 };
/** How far back it goes, and how often that is written down. */
const REWIND = { seconds: 4, every: 0.25, least: 0.5 };
const TRAIL = { radius: 1.6, seconds: 5 };
/** Where a boomerang ends up, in front of the player. */
const RETURN_REACH = 2.5;
const BOWL = { range: 1.6, weight: 200, speed: 11 };

/** The picks of one run. Each bends a verb; none only makes a number bigger. */
export class Modifiers {
  private readonly active = new Set<ModifierId>();
  private slip = 0;
  /** Launches decided in the middle of a collision, made once the step is over. */
  private bounces: { entity: Entity; target: () => Vector3 | null; share: number }[] = [];

  constructor(private readonly game: Game) {
    const { events } = game;
    events.on('throw', ({ entity, others, target }) => {
      if (this.has('meteor') && !game.player.grounded) for (const e of [entity, ...others]) e.spent.add('falling');
      if (this.has('slip')) this.slip = SLIP.time;
      if (this.has('echo')) this.echo(entity, target);
      if (this.has('crush') && game.grab.heldFor >= CRUSH_TIME) entity.spent.add('charged');
      if (this.has('soak')) entity.power = Math.max(entity.power, this.soaked);
      this.soaked = 1;
    });
    events.on('grab', () => (this.soaked = 1));
    events.on('impact', ({ a, b, point }) => {
      for (const [thrown, other] of [[a, b], [b, a]] as const) if (thrown?.thrown) this.onLand(thrown, other, point);
    });
    events.on('death', ({ kind, entity }) => {
      if (kind === 'enemy' && this.has('siphon')) game.player.heal(SIPHON);
      if (kind === 'prop' && entity?.thrown && this.has('shatter')) game.blasts.add({ point: entity.center, ...SHATTER, color: 'dust', ignore: entity });
    });
    events.on('gate', () => {
      if (this.has('breaker')) game.player.heal(BREAKER);
    });
    events.on('dodge', ({ point }) => {
      if (this.has('trail')) game.ground.add(game.attunement.now, point, TRAIL.radius, TRAIL.seconds);
    });
    game.projectiles.onDodged = () => {
      if (this.has('blink')) this.blink = BLINK.time;
    };
    game.player.onFatal = () => this.secondWind() || this.rewind();
  }

  private soaked = 1;
  private blink = 0;
  private winded = false;
  private rewound = false;
  /** Where the player was, newest last. */
  private past: { at: Vector3; health: number }[] = [];
  private sinceNoted = 0;
  private relief = 0;

  /** How fast time runs. */
  get pace(): number {
    return this.blink > 0 ? BLINK.speed : 1;
  }

  get list(): ModifierDef[] {
    return MODIFIERS.filter((m) => this.active.has(m.id as ModifierId));
  }

  /** True once the held body will implode, for the renderer. */
  get charged(): boolean {
    return this.has('crush') && this.game.grab.held !== null && this.game.grab.heldFor >= CRUSH_TIME;
  }

  has(id: ModifierId): boolean {
    return this.active.has(id);
  }

  add(id: string): void {
    if (!MODIFIERS.some((m) => m.id === id)) throw new Error(`Unknown modifier "${id}"`);
    this.active.add(id as ModifierId);
    this.game.projectiles.reflect = this.has('reflect');
  }

  clear(): void {
    this.active.clear();
    this.blink = 0;
    this.winded = this.rewound = false;
    this.past = [];
    this.relief = 0;
    this.bounces = [];
    this.slip = 0;
    this.soaked = 1;
    this.game.projectiles.reflect = false;
  }

  /** A new district: what works once in each works again. */
  refresh(): void {
    this.winded = this.rewound = false;
    this.past = [];
    this.bounces = [];
  }

  update(dt: number): void {
    const { player, grab, projectiles } = this.game;
    this.slip = Math.max(0, this.slip - dt);
    player.boost = this.slip > 0 ? SLIP.boost : 1;
    this.blink = Math.max(0, this.blink - dt / BLINK.speed);
    if (this.relief > 0) player.heal(this.relief);
    this.relief = 0;
    if (this.has('rewind')) this.note(dt);
    player.airLift = this.has('updraft');
    if (this.has('tow')) this.tow();
    player.maxFall = this.has('hang') && grab.held ? HANG_FALL : Infinity;
    if (this.has('soak') && grab.held) {
      const n = projectiles.absorb(grab.held.center, SOAK.range);
      this.soaked = Math.min(SOAK.max, this.soaked + n * SOAK.power);
    }
    if (this.has('bowl') && player.dodging) this.bowl();
    for (const { entity, target, share } of this.bounces) {
      const to = target();
      if (!entity.disposed && to) this.sling(entity, to, share);
    }
    this.bounces = [];
  }

  private onLand(entity: Entity, other: Entity | undefined, point: Vector3): void {
    const { blasts } = this.game;
    const once = (key: string) => !entity.spent.has(key) && !!entity.spent.add(key);
    if (entity.spent.has('charged') && once('crush')) {
      blasts.add({ point, ...CRUSH, color: 'gravity', push: -10, ignore: entity.kind === 'prop' ? entity : undefined });
    }
    if (this.has('volatile') && entity.kind === 'enemy' && once('volatile')) {
      blasts.add({ point, ...VOLATILE, color: 'fire' });
    }
    if (entity.spent.has('falling') && once('meteor')) {
      blasts.add({ point, ...METEOR, color: 'fire', ignore: entity });
    }
    if (this.has('well') && once('well')) this.well(entity, point);
    if (this.has('ricochet') && other?.kind === 'enemy' && once('ricochet')) {
      const next = this.nearestEnemy(point, RICOCHET_RANGE, (e) => e !== other && e !== entity);
      if (next) {
        this.bounces.push({ entity, target: () => (next.alive ? next.center : null), share: 0.9 });
        return;
      }
    }
    if (this.has('boomerang') && entity.kind === 'prop' && other !== undefined && once('boomerang')) {
      const { player, camera } = this.game;
      const back = () => player.position.add(new Vector3(camera.forward.x, 0, camera.forward.z).normalize().scaleInPlace(RETURN_REACH));
      this.bounces.push({ entity, target: back, share: 0.55 });
    }
  }

  private secondWind(): boolean {
    if (!this.has('wind') || this.winded) return false;
    this.winded = true;
    const { player, blasts } = this.game;
    // On the next step, once the hit has been counted.
    this.relief = WIND.health;
    blasts.add({ point: player.position, radius: WIND.radius, damage: WIND.damage, push: 20, color: 'gravity' });
    return true;
  }

  private note(dt: number): void {
    this.sinceNoted += dt;
    if (this.sinceNoted < REWIND.every) return;
    this.sinceNoted = 0;
    const { player } = this.game;
    this.past.push({ at: player.position.clone(), health: player.health });
    if (this.past.length > REWIND.seconds / REWIND.every) this.past.shift();
  }

  private rewind(): boolean {
    const [then] = this.past;
    if (!this.has('rewind') || this.rewound || !then) return false;
    this.rewound = true;
    const { player, events } = this.game;
    const from = player.position.clone();
    // Never to the brink of the same death.
    player.restore(then.at, 1);
    this.relief = Math.max(then.health, player.maxHealth * REWIND.least) - 1;
    this.past = [];
    events.emit('rewind', { from, to: then.at.clone() });
    return true;
  }

  /** Whoever is close to a flying body goes with it. */
  private tow(): void {
    const { entities, director } = this.game;
    for (const body of entities.all) {
      if (!body.thrown || body.spent.has('towed')) continue;
      const v = body.velocity();
      if (v.lengthSquared() < 100) continue;
      for (const e of director.list) {
        if (e === body || !e.alive || e.held || e.thrown || e.mass > TOW.weight || !e.liftable) continue;
        if (Vector3.Distance(e.center, body.center) > TOW.range) continue;
        e.tumble();
        e.launch(v.scale(TOW.share).addInPlaceFromFloats(0, 2, 0), Vector3.Zero(), 0);
        e.spent.add('towed');
      }
    }
  }

  private echo(thrown: Entity, target: Vector3): void {
    const { entities, player } = this.game;
    let best: Entity | null = null;
    let nearest = ECHO_RANGE;
    for (const e of entities.all) {
      if (e === thrown || e.kind !== 'prop' || !e.grabbable || e.held || e.thrown || (e.weight ?? 0) > ECHO_WEIGHT) continue;
      const d = Vector3.Distance(e.position, player.position);
      if (d < nearest) {
        nearest = d;
        best = e;
      }
    }
    if (!best) return;
    // Lifted off the floor first, or it would dig in.
    best.onGrabbed();
    best.onReleased();
    this.sling(best, target, 1);
  }

  private sling(entity: Entity, target: Vector3, share: number): void {
    const launch = solveLaunch({
      from: entity.position,
      target,
      weight: entity.mass,
      force: this.game.tuning.get('launchForce') * share,
      gravity: GRAVITY,
      swingDirection: Vector3.ZeroReadOnly,
      swingAmount: 0,
      swingBonus: 0,
    });
    const spent = [...entity.spent];
    entity.launch(launch.velocity, launch.curve, launch.duration);
    // A bounce is part of the same throw: what has gone off stays gone off.
    for (const key of spent) entity.spent.add(key);
  }

  private well(source: Entity, point: Vector3): void {
    this.game.events.emit('blast', { point, radius: WELL_RANGE * 0.6, color: 'gravity' });
    for (const e of this.game.director.list) {
      if (e === source || !e.alive || e.held || e.mass > WELL_WEIGHT) continue;
      const pull = point.subtract(e.position);
      const d = pull.length();
      if (d > WELL_RANGE || d < 0.5) continue;
      e.tumble();
      e.launch(pull.scaleInPlace((3 + d * 1.6) / d).addInPlaceFromFloats(0, 3, 0), Vector3.Zero(), 0);
    }
  }

  private bowl(): void {
    const { player, director } = this.game;
    for (const e of director.list) {
      if (!e.active || e.mass > BOWL.weight) continue;
      const away = e.position.subtract(player.position);
      if (Math.abs(away.y) > 2) continue;
      away.y = 0;
      if (away.length() > BOWL.range + e.def.radius) continue;
      const v = player.velocity;
      const push = new Vector3(v.x, 0, v.z).normalize().addInPlace(away.normalize()).normalize();
      e.tumble();
      e.launch(push.scaleInPlace(BOWL.speed).addInPlaceFromFloats(0, 4, 0), Vector3.Zero(), 0);
      e.body.setAngularVelocity(new Vector3(push.z * 0.6, 0, -push.x * 0.6));
    }
  }

  private nearestEnemy(from: Vector3, range: number, accept: (e: Enemy) => boolean): Enemy | null {
    let best: Enemy | null = null;
    let nearest = range;
    for (const e of this.game.director.list) {
      if (!e.alive || e.held || !accept(e)) continue;
      const d = Vector3.Distance(e.position, from);
      if (d >= nearest || this.game.physics.raycast(from, e.center, Layer.World)) continue;
      nearest = d;
      best = e;
    }
    return best;
  }
}

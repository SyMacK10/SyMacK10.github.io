import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Random } from '../core/random';
import { Boss } from '../entities/Boss';
import type { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import type { Game } from '../Game';
import { Day, FRAGMENTS, WIND_DOWN, type Mark } from '../run/Day';
import { Heat } from '../run/Heat';
import { WakeScene } from '../run/WakeScene';
import type { CityLife } from './CityLife';
import type { CityPlan } from './plan';
import type { Ledge, Place, Way } from './Place';
import type { Works } from './Works';

/** Whoever keeps a way out takes up their post when the player is this near. */
const POST = 64;
/** What is left behind this far away is out of the fight. */
const LOST = 92;
/** Close enough to a way out to see what has to be done there. */
const NEAR = 46;
/** Every alarm brings more of them. */
const ALARM = 20;
/** Time to read what was found before choosing a card. */
const READING = 6.5;
const LESSON = 9;
/** Reinforcements land no farther off than this, and things to throw lie no farther. */
const AROUND = 38;
const MEND = 60;

/** A boss lands no nearer than this, and no farther. */
const BOSS = [11, 20];

/** What is known about a way out: nothing yet, a dead end, or the one that works. */
export type Known = 'unknown' | 'dead' | 'right';

export interface Exit {
  way: Way;
  locks: Entity[];
  /** `working`: it has been set going, and it remains to be seen what comes of it. */
  state: 'shut' | 'working' | 'done';
  /** Seconds until then, and whether they have begun to run. */
  left: number;
  begun: boolean;
  /** Who has yet to take up their post. */
  waiting: Way['guards'];
  /** Clears the way. */
  clear?(): void;
}

/** What the day has come to before it leads here. */
export type Before = Pick<Day, 'time' | 'kills' | 'fragments'>;

const memory = (id: string) => `way:${id}`;

/** Part of a day: one place of the city. Four ways lead out of it, or seem to; where each of them ends is kept for the next day. */
export class Escape extends Day {
  readonly exits: Exit[];
  protected readonly stock: string[];
  private readonly posted = new Map<Enemy, [Exit, Way['guards'][number]]>();
  /** Seconds that an alarm keeps the right way shut for. */
  private sealed = 0;
  /** Seconds until the card that was earned is offered. */
  private owed = 0;

  constructor(
    game: Game,
    random: Random,
    loop: boolean,
    readonly where: Place,
    private readonly plan: CityPlan,
    private readonly life: CityLife,
    private readonly works: Works,
    /** The day has just started over. */
    again = false,
    /** Or comes from another place. */
    before: Before | null = null,
  ) {
    super(game, random, loop);
    if (before) ({ time: this.time, kills: this.kills, fragments: this.fragments } = before);
    this.stock = where.stock;
    this.heat = new Heat(where.active);
    this.exits = where.ways.map((way) => ({
      way,
      locks: way.locks.map(([x, y, z, yaw]) => game.spawnProp('lock', new Vector3(x, y, z), yaw)),
      state: 'shut',
      left: 0,
      begun: false,
      waiting: [...way.guards],
      clear: way.bar && game.level.bar(way.bar),
    }));
    const remembered = this.exits.filter(({ way }) => this.known(way) !== 'unknown');
    const right = remembered.find(({ way }) => !way.pays);
    if (right) this.announce('You remember', right.way.memory, LESSON);
    else if (remembered.length > 0) this.announce('You remember', remembered.map(({ way }) => way.memory).join(' '), LESSON);
    else this.announce(where.name, where.intro, LESSON);
    if (loop && again) {
      this.wake = new WakeScene(game, game.profile.scene);
      this.phase = 'wake';
    } else if (!before) this.dawn();
  }

  override dispose(): void {
    super.dispose();
    // The place may stay for another day, and that puts up gates of its own.
    for (const { clear } of this.exits) clear?.();
  }

  known(way: Way): Known {
    if (!this.game.profile.knows(memory(way.id))) return 'unknown';
    return way.pays ? 'dead' : 'right';
  }

  /** The way out the player is at, if any. */
  get here(): Exit | null {
    const { x, z } = this.game.player.position;
    let best: Exit | null = null;
    let least = NEAR;
    for (const exit of this.exits) {
      const d = Math.hypot(exit.way.at[0] - x, exit.way.at[1] - z);
      if (d < least) [best, least] = [exit, d];
    }
    return best;
  }

  /** The one that works is under way: only the train is missing. */
  private get called(): Exit | undefined {
    return this.exits.find(({ way, state }) => !way.pays && state !== 'shut');
  }

  override get objective(): string {
    if (this.settled) return '';
    const { called, here, boss } = this;
    if (boss instanceof Warden && boss.broken) return this.finisher(boss);
    const { away, find } = this.where;
    if (called) {
      if (away.by === 'foot') {
        if (called.state === 'done') return away.go;
        return this.sealed > 0 ? `${away.sealed}: ${Math.ceil(this.sealed)} s` : `${called.way.starts}: ${Math.ceil(called.left)} s`;
      }
      const { waits, next } = this.life.railway.due;
      if (next === Infinity) return called.way.starts;
      return waits ? 'Get on the train' : `Be on the platform: train in ${Math.ceil(next)} s`;
    }
    if (here) {
      const { way, locks, state } = here;
      if (state === 'working') return way.starts;
      if (state === 'done' || this.known(way) === 'dead') return way.memory;
      return `Break ${way.target}: ${locks.filter((l) => !l.alive).length} of ${locks.length}`;
    }
    const right = this.exits.find(({ way }) => this.known(way) === 'right');
    return right ? `Get to ${right.way.name}` : find;
  }

  override get place(): string {
    return `${this.where.name}, ${this.here?.way.name ?? this.where.between}`;
  }

  override get ending(): string[] {
    return this.where.ending;
  }

  override get marks(): Mark[] {
    if (this.settled) return [];
    const { away } = this.where;
    const out = { at: Vector3.FromArray(away.mark), exit: true };
    if (this.called) return [away.by === 'train' ? { at: new Vector3(this.life.railway.door, away.platform.top + 1.4, away.platform.edge - 1), exit: true } : out];
    const { here } = this;
    if (here) return here.state === 'shut' && this.known(here.way) !== 'dead' ? here.locks.filter((l) => l.alive).map((l) => ({ at: l.position, exit: false })) : [];
    return this.exits.some(({ way }) => this.known(way) === 'right') ? [out] : [];
  }

  override get locksLeft(): number | null {
    return this.here?.state === 'shut' ? this.here.locks.filter((l) => l.alive).length : null;
  }

  /** Debug and tests. */
  override breakLocks(): void {
    for (const lock of this.here?.locks ?? []) if (lock.alive) this.game.destroy(lock);
  }

  override update(dt: number): void {
    const { game } = this;
    if (this.winding > 0) {
      this.winding -= dt;
      if (this.winding <= 0) this.showResult();
    } else if (!this.outcome) {
      this.time += dt;
      this.heat.tick(dt);
      this.reinforce(dt);
      this.restock(dt);
      this.post();
      this.hunt('It will not stop. Get out of here.');
      this.work(dt);
      this.repay(dt);
      if (!game.player.alive) this.end('captured');
      else if (this.away) this.leave();
    }
    const { warden } = this;
    if (!warden) return;
    warden.think(dt * warden.pace, game.director);
    // Until it is thrown into the river, if this is where it stands and fights.
    if (warden.broken && warden !== this.boss) warden.leave();
    if (warden.fallen && warden === this.boss) this.beaten();
    if (warden.gone || warden.fallen) this.dismissWarden();
  }

  /** Whether the player is through. */
  private get away(): boolean {
    const { away } = this.where;
    const p = this.game.player.position;
    if (!this.called) return false;
    if (away.by === 'train') return this.life.railway.boards(p);
    const { from, to } = away;
    return this.called.state === 'done' && p.x > from[0] && p.x < to[0] && p.y > from[1] && p.y < to[1] && p.z > from[2] && p.z < to[2];
  }

  /** Out of the city, or on to another part of it. */
  private leave(): void {
    if (!this.where.next) {
      this.end('escaped');
      return;
    }
    this.fragments += FRAGMENTS.boss;
    this.winding = WIND_DOWN.boss;
    this.standDown();
  }

  protected override showResult(): void {
    if (this.outcome) super.showResult();
    else this.turnPage();
  }

  protected override onwards(): void {
    if (this.where.next) this.game.moveOn(this.where.next);
  }

  /** The one who is there to stop it, now that it has come to that. */
  private callBoss(): void {
    const { boss } = this.where;
    if (!boss || this.boss) return;
    const at = this.openSpot(this.game.player.position, BOSS[0], BOSS[1]);
    if (boss === 'warden') {
      this.dismissWarden();
      this.boss = this.callWarden(at);
    } else {
      const enemy = this.game.director.spawn(boss, at);
      if (enemy instanceof Boss) this.boss = enemy;
    }
    if (this.boss) this.announce(this.boss.info.name, this.boss.info.hint, LESSON);
  }

  private beaten(): void {
    this.fragments += FRAGMENTS.boss;
    this.boss = null;
  }

  protected override get mix(): Record<string, number> {
    return this.where.mix;
  }

  protected override get middle(): Vector3 {
    return this.game.player.position.clone();
  }

  protected override landings(): Vector3[] {
    const { x, z } = this.game.player.position;
    return this.plan.drops.filter(([a, b]) => Math.hypot(a - x, b - z) < AROUND).map(([a, b]) => new Vector3(a + (this.random() - 0.5) * 2, 0.15, b + (this.random() - 0.5) * 2));
  }

  /** Off the ground, where nothing down there is of any use. */
  private get upstairs(): Ledge | null {
    const { ledge } = this.where;
    return ledge && this.game.player.position.y > ledge.top - 0.4 ? ledge : null;
  }

  protected override within(p: Vector3): boolean {
    const { upstairs } = this;
    return upstairs ? p.y > upstairs.top - 0.4 && p.x > upstairs.x0 && p.x < upstairs.x1 && p.z < upstairs.edge : this.includes(p);
  }

  protected override stockSpot(): Vector3 {
    const { upstairs } = this;
    if (!upstairs) return super.stockSpot();
    const { x0, x1, back, roof } = upstairs;
    return new Vector3(x0 + 2 + this.random() * (x1 - x0 - 8), roof - 1.4, back + 0.9);
  }

  protected override includes(p: Vector3): boolean {
    const { x, z } = this.game.player.position;
    return Math.hypot(p.x - x, p.z - z) < AROUND;
  }

  protected override onPicked(name: string): void {
    this.announce(name, 'It lasts as long as the day does.');
  }

  protected override onDeath(kind: string, entity: Entity | undefined): void {
    super.onDeath(kind, entity);
    if (kind === 'enemy' && entity && entity === this.boss) this.beaten();
    if (kind !== 'prop' || !entity) return;
    const exit = this.exits.find((e) => e.locks.includes(entity));
    if (!exit) return;
    this.game.events.emit('gate', { point: entity.position.clone() });
    if (exit.state !== 'shut' || exit.locks.some((l) => l.alive)) return;
    const { way } = exit;
    const { alarm, away } = this.where;
    exit.state = 'working';
    exit.left = way.takes;
    this.heat.add(ALARM);
    if (way.pays) {
      if (away.by === 'train') this.life.railway.hold(alarm.seconds);
      else this.sealed = alarm.seconds;
    }
    this.announce(way.starts, way.pays ? alarm.text : 'They know where you are.');
  }

  /** What comes of it, once it has run its course. */
  private work(dt: number): void {
    this.sealed = Math.max(0, this.sealed - dt);
    for (const exit of this.exits) {
      if (exit.state !== 'working' || (!exit.way.pays && this.sealed > 0)) continue;
      if (!exit.begun) {
        exit.begun = true;
        this.works.start(exit.way.id);
        if (!exit.way.pays) this.callBoss();
      }
      if ((exit.left -= dt) <= 0) this.finish(exit);
    }
  }

  private finish(exit: Exit): void {
    const { way } = exit;
    exit.state = 'done';
    exit.clear?.();
    this.game.profile.learn(memory(way.id));
    this.announce(...way.lesson, LESSON);
    if (!way.pays) {
      const { away } = this.where;
      if (away.by === 'train') this.life.railway.stopAt(away.platform);
      return;
    }
    const { fragments, pick, heal } = way.pays;
    this.fragments += fragments;
    if (heal) this.game.player.heal(MEND);
    if (pick) this.owed = READING;
  }

  private repay(dt: number): void {
    if (this.owed <= 0) return;
    this.owed -= dt;
    if (this.owed <= 0) this.choose();
  }

  /** People are where the player is: those at the nearest way out, and nobody far behind. */
  private post(): void {
    const { player, director } = this.game;
    const { x, z } = player.position;
    for (const e of [...director.list]) {
      if (e.held || !e.alive || Math.hypot(e.position.x - x, e.position.z - z) < LOST) continue;
      const at = this.posted.get(e);
      at?.[0].waiting.push(at[1]);
      this.posted.delete(e);
      director.remove(e);
    }
    for (const exit of this.exits) {
      if (exit.waiting.length === 0 || Math.hypot(exit.way.at[0] - x, exit.way.at[1] - z) > POST) continue;
      // One at a time: all at once would be felt.
      const guard = exit.waiting.pop();
      if (!guard) continue;
      const enemy = director.spawn(guard[0], new Vector3(guard[1], 0.15, guard[2]));
      enemy.waits = true;
      this.posted.set(enemy, [exit, guard]);
      return;
    }
  }
}

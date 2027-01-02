import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Random } from '../core/random';
import type { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import type { Game } from '../Game';
import { Day, type Mark } from '../run/Day';
import { Heat } from '../run/Heat';
import { WakeScene } from '../run/WakeScene';
import type { CityLife } from './CityLife';
import type { CityPlan } from './plan';
import { PLATFORM, type Way, type WayId } from './ways';
import { WORKING, type Works } from './Works';

/** Opponents kept on the player at no heat and at full heat. */
const ACTIVE = [3, 10];
const MIX = { agent: 5, riot: 2, drone: 2, marksman: 1 };
/** Whoever keeps a way out takes up their post when the player is this near. */
const POST = 64;
/** What is left behind this far away is out of the fight. */
const LOST = 92;
/** Close enough to a way out to see what has to be done there. */
const NEAR = 46;
/** Every alarm brings more of them. */
const ALARM = 20;
/** And stops the trains for this long: whoever has to try the other ways first pays for it in time. */
const HOLD = 180;
/** Time to read what was found before choosing a card. */
const READING = 6.5;
const LESSON = 9;
/** Reinforcements land no farther off than this, and things to throw lie no farther. */
const AROUND = 38;
const MEND = 60;

const ENDING = [
  'The doors close on the platform, the guns and the noise.',
  'Downtown slides past at the height of the second floor. Nobody up here looks out of the window.',
  'You have sat in this seat before. This time you stay awake.',
];

/** What is known about a way out: nothing yet, a dead end, or the one that works. */
export type Known = 'unknown' | 'dead' | 'right';

export interface Exit {
  way: Way;
  locks: Entity[];
  /** `working`: it has been set going, and it remains to be seen what comes of it. */
  state: 'shut' | 'working' | 'done';
  /** Who has yet to take up their post. */
  waiting: Way['guards'];
}

const memory = (id: WayId) => `way:${id}`;

/** A day in downtown. Four ways lead out of it, or seem to; where each of them ends is kept for the next day. */
export class Escape extends Day {
  readonly exits: Exit[];
  protected readonly stock = ['newsbox', 'bin', 'mailbox', 'newsbox'];
  private readonly posted = new Map<Enemy, [Exit, Way['guards'][number]]>();
  private timer = 0;
  /** Seconds until the card that was earned is offered. */
  private owed = 0;

  constructor(
    game: Game,
    random: Random,
    loop: boolean,
    private readonly plan: CityPlan,
    private readonly life: CityLife,
    private readonly works: Works,
    /** The day has just started over. */
    again = false,
  ) {
    super(game, random, loop);
    this.heat = new Heat(ACTIVE);
    this.exits = (plan.ways ?? []).map((way) => ({
      way,
      locks: way.locks.map(([x, y, z, yaw]) => game.spawnProp('lock', new Vector3(x, y, z), yaw)),
      state: 'shut',
      waiting: [...way.guards],
    }));
    const remembered = this.exits.filter(({ way }) => this.known(way) !== 'unknown');
    const right = remembered.find(({ way }) => !way.pays);
    if (right) this.announce('You remember', right.way.memory, LESSON);
    else if (remembered.length > 0) this.announce('You remember', remembered.map(({ way }) => way.memory).join(' '), LESSON);
    else this.announce('Downtown', 'The agency has closed every street. There are four ways out on the map.', LESSON);
    if (loop && again) {
      this.wake = new WakeScene(game, game.profile.scene);
      this.phase = 'wake';
    }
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
    if (this.called) {
      const { waits, next } = this.life.railway.due;
      if (next === Infinity) return this.called.way.starts;
      return waits ? 'Get on the train' : `Be on the platform: train in ${Math.ceil(next)} s`;
    }
    const { here } = this;
    if (here) {
      const { way, locks, state } = here;
      if (state === 'working') return way.starts;
      if (state === 'done' || this.known(way) === 'dead') return way.memory;
      return `Break ${way.target}: ${locks.filter((l) => !l.alive).length} of ${locks.length}`;
    }
    const right = this.exits.find(({ way }) => this.known(way) === 'right');
    return right ? `Get to ${right.way.name}` : 'Find a way out of downtown';
  }

  override get place(): string {
    return `Downtown, ${this.here?.way.name ?? 'the streets'}`;
  }

  override get ending(): string[] {
    return ENDING;
  }

  override get marks(): Mark[] {
    if (this.settled) return [];
    if (this.called) return [{ at: new Vector3(this.life.railway.door, PLATFORM.top + 1.4, PLATFORM.edge - 1), exit: true }];
    const { here } = this;
    if (here) return here.state === 'shut' && this.known(here.way) !== 'dead' ? here.locks.filter((l) => l.alive).map((l) => ({ at: l.position, exit: false })) : [];
    const right = this.exits.find(({ way }) => this.known(way) === 'right');
    return right ? [{ at: new Vector3(right.way.at[0], PLATFORM.top + 1.4, right.way.at[1]), exit: true }] : [];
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
      this.hunt('It will not stop. Get out of downtown.');
      this.work(dt);
      this.repay(dt);
      if (!game.player.alive) this.end('captured');
      else if (this.called && this.life.railway.boards(game.player.position)) this.end('escaped');
    }
    const { warden } = this;
    if (!warden) return;
    warden.think(dt, game.director);
    if (warden.broken) warden.leave();
    if (warden.gone) this.dismissWarden();
  }

  protected override get mix(): Record<string, number> {
    return MIX;
  }

  protected override get middle(): Vector3 {
    return this.game.player.position.clone();
  }

  protected override landings(): Vector3[] {
    const { x, z } = this.game.player.position;
    return this.plan.drops.filter(([a, b]) => Math.hypot(a - x, b - z) < AROUND).map(([a, b]) => new Vector3(a + (this.random() - 0.5) * 2, 0.15, b + (this.random() - 0.5) * 2));
  }

  /** On the platform, where nothing down in the street is of any use. */
  private get upstairs(): boolean {
    return this.game.player.position.y > PLATFORM.top - 0.4;
  }

  protected override within(p: Vector3): boolean {
    return this.upstairs ? p.y > PLATFORM.top - 0.4 && p.x > PLATFORM.x0 && p.x < PLATFORM.x1 && p.z < PLATFORM.edge : this.includes(p);
  }

  protected override stockSpot(): Vector3 {
    if (!this.upstairs) return super.stockSpot();
    const { x0, x1, back, roof } = PLATFORM;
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
    if (kind !== 'prop' || !entity) return;
    const exit = this.exits.find((e) => e.locks.includes(entity));
    if (!exit) return;
    this.game.events.emit('gate', { point: entity.position.clone() });
    if (exit.state !== 'shut' || exit.locks.some((l) => l.alive)) return;
    const { way } = exit;
    exit.state = 'working';
    this.timer = WORKING[way.id];
    this.works.start(way.id);
    this.heat.add(ALARM);
    if (way.pays) this.life.railway.hold(HOLD);
    this.announce(way.starts, way.pays ? 'The alarm is out. It stops every train for three minutes.' : 'They know where you are.');
  }

  /** What comes of it, once it has run its course. */
  private work(dt: number): void {
    const exit = this.exits.find((e) => e.state === 'working');
    if (!exit || (this.timer -= dt) > 0) return;
    const { way } = exit;
    exit.state = 'done';
    this.game.profile.learn(memory(way.id));
    this.announce(...way.lesson, LESSON);
    if (!way.pays) {
      this.life.railway.stopAt(PLATFORM);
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

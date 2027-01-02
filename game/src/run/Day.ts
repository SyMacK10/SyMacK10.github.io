import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { draw, pickWeighted, type Random } from '../core/random';
import { HEAT, MODIFIERS, TOP_TIER, TREE_IDS, WARDEN } from '../data';
import type { Boss } from '../entities/Boss';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import type { Game } from '../Game';
import type { Heat } from './Heat';
import { Lab } from './Lab';
import { Cursor } from './Cursor';
import { PickMenu } from './PickMenu';
import type { Prologue } from './Prologue';
import type { WakeScene } from './WakeScene';

/**
 * `prologue`: the walk before the first day. `wake`: the scene at the start of the day. `tree`: choosing whose powers it is to be.
 * `pick`: choosing a modifier. `tier`: a boss is down and
 * the power grows, or the day goes on in another place. `over`: the result. `lab`: spending fragments before the next day.
 */
export type Phase = 'prologue' | 'wake' | 'tree' | 'play' | 'pick' | 'tier' | 'over' | 'lab';
export type Outcome = 'captured' | 'escaped';

export interface Banner {
  title: string;
  text: string;
  /** How long it stays, if not as long as usual. */
  seconds?: number;
  /** Goes up with every new banner. */
  id: number;
}

export interface RunStats {
  time: number;
  kills: number;
  heat: number;
  fragments: number;
}

/** Somewhere to go: a lock to break, or the way out. */
export interface Mark {
  at: Vector3;
  exit: boolean;
}

const PICK_HEAL = 35;
/** After a boss falls, or the player does, how long the world keeps moving. */
export const WIND_DOWN = { boss: 1.6, captured: 1.5, escaped: 3 };
/** Presses made in the last moments of play should not dismiss a screen. */
const SCREEN_GUARD = 0.6;
export const FRAGMENTS = { block: 5, boss: 25, escape: 80 };
/** Above this heat every takedown is worth twice as much. */
const HOT = 60;
const SUPPRESSORS = 2;
/** Fewer things to throw than this, and more are dropped in. Without them a boss or a lock could never be broken. */
const STOCK_LEAST = 4;
const STOCK_EVERY = 2.5;
/** Set once the Warden has shown itself, so that it need not be introduced again. */
export const WARDEN_SEEN = 'warden';

/** What every day is made of, wherever it is spent: heat, reinforcements, picks, the Warden, and how it ends. */
export abstract class Day {
  phase: Phase = 'play';
  outcome: Outcome | null = null;
  heat!: Heat;
  readonly menu = new PickMenu();
  /** Which of the trees is looked at. */
  readonly trees = new Cursor('x');
  readonly lab: Lab;
  prologue: Prologue | null = null;
  wake: WakeScene | null = null;
  banner: Banner = { title: '', text: '', id: 0 };
  time = 0;
  kills = 0;
  fragments = 0;
  boss: Boss | Warden | null = null;
  warden: Warden | null = null;

  protected spawnTimer = HEAT.spawnInterval[0];
  protected stockTimer = STOCK_EVERY;
  /** The boss is down, or the run is over: seconds until the next screen. */
  protected winding = 0;
  private guard = 0;
  private readonly off: () => void;

  constructor(
    protected readonly game: Game,
    protected readonly random: Random,
    /** Scenes before and a lab after. Without them one run follows straight after another. */
    protected readonly loop: boolean,
  ) {
    const { events, director, profile } = game;
    this.off = events.on('death', ({ kind, entity }) => this.onDeath(kind, entity));
    director.onCall = (count, below) => this.call(count, below);
    this.menu.rerolls = profile.level('reroll');
    this.lab = new Lab(profile);
  }

  /** What to do now. */
  abstract get objective(): string;
  /** Where the player is, for the result. */
  abstract get place(): string;
  /** The story told on getting away. */
  abstract get ending(): string[];
  abstract get marks(): Mark[];
  /** Of those in front of the player; null if there are none. */
  abstract get locksLeft(): number | null;
  abstract breakLocks(): void;
  abstract update(dt: number): void;

  /** Who comes as reinforcement, and where they can land. */
  protected abstract get mix(): Record<string, number>;
  protected abstract landings(): Vector3[];
  /** Whether this place is part of where the fight is. */
  protected abstract includes(p: Vector3): boolean;
  /** Somewhere to put things when nowhere else will do. */
  protected abstract get middle(): Vector3;
  /** What falls from above when there is nothing left to throw. */
  protected abstract readonly stock: string[];
  /** A boss at this district's end is down. */
  protected onwards(): void {}
  protected heatRate = 1;

  /** Nothing the player does matters any more, for now. */
  get settled(): boolean {
    return this.winding > 0 || this.outcome !== null;
  }

  get stats(): RunStats {
    return { time: this.time, kills: this.kills, heat: this.heat.value, fragments: this.fragments };
  }

  /** Runs instead of the simulation while a scene or menu is up. */
  updateMenu(dt: number): void {
    const { input } = this.game;
    this.guard -= dt;
    const confirmed = this.guard <= 0 && input.pressed('confirm');
    switch (this.phase) {
      case 'wake':
        if (!this.wake?.update(dt)) return;
        this.wake = null;
        this.game.profile.sceneSeen();
        this.game.camera.reset();
        this.dawn();
        break;
      case 'tree':
        if (!this.trees.update(dt, input)) return;
        this.game.setTree(TREE_IDS[this.trees.at]);
        this.game.profile.tree = this.game.tree;
        this.phase = 'play';
        break;
      case 'pick':
        this.updatePick(dt);
        break;
      case 'tier':
        if (confirmed) this.onwards();
        break;
      case 'over':
        if (!confirmed) return;
        if (!this.loop) {
          this.game.reset();
          return;
        }
        this.phase = 'lab';
        this.lab.open();
        break;
      default:
        if (this.lab.update(dt, input)) this.game.reset();
    }
  }

  /** The day begins: with a choice, where there is one. */
  protected dawn(): void {
    this.phase = 'play';
    if (!this.game.choosy) return;
    this.trees.open(TREE_IDS.length, TREE_IDS.indexOf(this.game.profile.tree));
    this.phase = 'tree';
  }

  /** Call it a day: what was gathered is kept. */
  giveUp(): void {
    if (this.outcome) return;
    this.prologue = null;
    this.wake = null;
    this.end('captured');
    this.winding = 0;
    this.showResult();
  }

  callWarden(at?: Vector3): Warden {
    if (this.warden) return this.warden;
    const { game } = this;
    const ground = at ?? this.openSpot(game.player.position, 9, 15);
    this.warden = game.entities.add(new Warden(game.physics, game.views, WARDEN, ground, game.tier >= TOP_TIER));
    game.profile.learn(WARDEN_SEEN);
    return this.warden;
  }

  dispose(): void {
    this.off();
    this.game.director.onCall = undefined;
  }

  protected onDeath(kind: string, entity: Entity | undefined): void {
    if (kind !== 'enemy' || !entity) return;
    if (!this.settled) {
      this.kills++;
      // A boss can call for more people for ever; they are worth nothing.
      if (!this.boss) this.fragments += this.heat.value >= HOT ? 2 : 1;
      if (entity instanceof Enemy && !this.game.modifiers.has('cool')) this.heat.add(entity.def.heat * this.heatRate);
    }
  }

  /** Cards to choose from, and no more play until one is taken. */
  protected choose(): void {
    this.offer();
    this.phase = 'pick';
    if (this.menu.options.length === 0) this.phase = 'play';
  }

  private offer(): void {
    const { modifiers, profile, tier, tree } = this.game;
    const owned = modifiers.list;
    const pool = MODIFIERS.filter((m) => (m.tree === 'shared' || m.tree === tree) && !owned.includes(m) && profile.unlocked(m.volume) && tier >= (m.tier ?? 1));
    // Other cards than those just turned down, as long as there are enough.
    const fresh = pool.filter((m) => !this.menu.options.includes(m));
    const count = 3 + profile.level('choice');
    this.menu.open(draw(fresh.length >= count ? fresh : pool, count, this.random));
  }

  private updatePick(dt: number): void {
    const { game } = this;
    const pick = this.menu.update(dt, game.input);
    if (pick === 'reroll') this.offer();
    else if (pick || this.menu.options.length === 0) {
      if (pick) game.modifiers.add(pick.id);
      game.player.heal(PICK_HEAL);
      this.menu.options = [];
      this.phase = 'play';
      this.onPicked(pick?.name ?? '');
    }
  }

  protected abstract onPicked(name: string): void;

  /** The Warden on the hunt: called at full heat, and gone once it has been beaten down. */
  protected hunt(text: string): void {
    if (!this.heat.full || this.warden) return;
    this.callWarden();
    this.announce('Heat 100: the Warden', text);
  }

  protected dismissWarden(): void {
    if (this.warden?.apart) this.scatter(this.warden.position);
    if (this.warden) this.game.entities.remove(this.warden);
    this.warden = null;
  }

  /** What is left of it flies about. */
  private scatter(at: Vector3): void {
    const { events } = this.game;
    for (const [up, radius] of [[-1.5, 4], [0.5, 6], [2.5, 4]]) events.emit('blast', { point: at.add(new Vector3(0, up, 0)), radius, color: 'fire' });
    events.emit('thud', { point: at.clone(), strength: 1 });
  }

  /** What is left to do about a Warden on its knees. */
  protected finisher(warden: Warden): string {
    switch (this.game.tree) {
      case 'time':
        return 'Slow time, and strike it apart';
      case 'elements':
        return 'Flood it, then strike it with storm';
      default:
        return warden.loose ? 'Throw it over the side' : 'Hold grab to tear it loose';
    }
  }

  /** When nearly everything has been thrown away, more falls from above. */
  protected restock(dt: number): void {
    this.stockTimer -= dt;
    if (this.stockTimer > 0) return;
    this.stockTimer = STOCK_EVERY;
    const { game } = this;
    if (!this.needsStock) return;
    let left = 0;
    for (const e of game.entities.all) if (e.kind === 'prop' && this.within(e.position) && game.grab.canLift(e)) left++;
    for (; left < STOCK_LEAST; left++) {
      const at = this.stockSpot();
      game.spawnProp(this.stock[Math.floor(this.random() * this.stock.length)], at);
    }
  }

  /** Where it starts to fall. */
  protected stockSpot(): Vector3 {
    const at = this.openSpot(this.game.player.position, 4, 13);
    at.y = this.game.director.dropHeight;
    return at;
  }

  /** Only those who throw things need things to throw. */
  protected get needsStock(): boolean {
    return this.game.tree === 'gravity';
  }

  /** Whether something lying here is still of use. */
  protected abstract within(p: Vector3): boolean;

  protected reinforce(dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = this.heat.interval;
    if (this.game.director.aliveCount < this.heat.wanted) this.dropIn(pickWeighted(this.mix, this.random));
  }

  protected call(count: number, below: number): boolean {
    const others = this.game.director.aliveCount - (this.boss instanceof Warden ? 0 : 1);
    if (this.settled || others >= below) return false;
    for (let i = 0; i < count; i++) this.dropIn(pickWeighted(this.mix, this.random));
    return true;
  }

  private dropIn(type: string): void {
    const { player, director } = this.game;
    const spots = this.landings().filter((p) => director.isClear(p));
    if (spots.length === 0) return;
    // Overlapping fields would leave nowhere to fight from.
    if (type === 'suppressor' && [...director.list].filter((e) => e.type === type && e.alive).length >= SUPPRESSORS) type = 'agent';
    const far = spots.filter((p) => Vector3.Distance(p, player.position) > HEAT.spawnMinDistance);
    const from = far.length > 0 ? far : spots;
    director.dropIn(type, from[Math.floor(this.random() * from.length)]);
  }

  /** Open ground between two distances from a point, where the fight is. */
  protected openSpot(from: Vector3, min: number, max: number): Vector3 {
    const cells = this.game.flow.freeCells().filter((c) => {
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      return d >= min && d <= max && c.y < 0.6 && this.includes(c);
    });
    return cells[Math.floor(this.random() * cells.length)] ?? this.middle;
  }

  /** The boss is beaten: everyone else gives up. */
  protected standDown(): void {
    const { game } = this;
    game.abilities.cancelAll();
    for (const e of game.director.list) if (e.alive && e !== this.boss) e.tumble();
    if (this.warden !== this.boss) this.warden?.leave();
  }

  protected end(outcome: Outcome): void {
    if (this.outcome) return;
    this.outcome = outcome;
    this.winding = WIND_DOWN[outcome];
    const { profile, abilities } = this.game;
    if (outcome === 'escaped') {
      this.fragments += FRAGMENTS.boss + FRAGMENTS.escape;
      this.standDown();
    } else abilities.cancelAll();
    // Banked at once: closing the page on the result must not lose it.
    profile.earn(this.fragments);
    profile.finish(outcome === 'escaped');
  }

  protected showResult(): void {
    this.guard = SCREEN_GUARD;
    if (this.outcome) {
      this.phase = 'over';
      return;
    }
    this.game.setTier(this.game.tier + 1);
    this.turnPage();
  }

  /** Something to read before it goes on elsewhere. */
  protected turnPage(): void {
    this.guard = SCREEN_GUARD;
    this.phase = 'tier';
  }

  protected announce(title: string, text: string, seconds?: number): void {
    this.banner = { title, text, seconds, id: this.banner.id + 1 };
  }
}

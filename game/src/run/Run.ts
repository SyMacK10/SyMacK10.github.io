import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { draw, pickWeighted, type Random } from '../core/random';
import { DISTRICTS, HEAT, MODIFIERS, POWERS, STORY, WARDEN } from '../data';
import { Boss } from '../entities/Boss';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import type { Game } from '../Game';
import type { DistrictLayout, Segment } from '../world/District';
import { Gate } from '../world/Gate';
import { MEMORY, Strikes } from '../world/Strikes';
import { Trains } from '../world/Trains';
import { Heat } from './Heat';
import { Lab } from './Lab';
import { PickMenu } from './PickMenu';
import { Prologue } from './Prologue';
import { WakeScene } from './WakeScene';

/**
 * `prologue`: the walk before the first day. `wake`: the scene at the start of the day. `pick`: choosing a modifier. `tier`: a boss is down and
 * the power grows. `over`: the result. `lab`: spending fragments before the next day.
 */
export type Phase = 'prologue' | 'wake' | 'play' | 'pick' | 'tier' | 'over' | 'lab';
export type Outcome = 'captured' | 'escaped';

export interface Banner {
  title: string;
  text: string;
  /** Goes up with every new banner. */
  id: number;
}

export interface RunStats {
  time: number;
  kills: number;
  heat: number;
  fragments: number;
}

const PICK_HEAL = 35;
/** After a boss falls, or the player does, how long the world keeps moving. */
const WIND_DOWN = { boss: 1.6, captured: 1.5, escaped: 3 };
/** Presses made in the last moments of play should not dismiss a screen. */
const SCREEN_GUARD = 0.6;
const WARDEN_VISIT = 7;
const PASSED = 1.6;
const FRAGMENTS = { block: 5, boss: 25, escape: 80 };
/** Above this heat every takedown is worth twice as much. */
const HOT = 60;
const RECALL = 3;
const SUPPRESSORS = 2;
/** Anyone this long behind the block's entrance will not find a way back. */
const STRAY_TIME = 14;
const STRAY_BEHIND = 6;
/** Fewer things to throw than this, and more are dropped in. Without them a boss or a lock could never be broken. */
const STOCK_LEAST = 4;
const STOCK_EVERY = 2.5;
const STOCK = ['crate', 'heavyCrate', 'crate', 'barrel'];
/** Set once the Warden has shown itself, so that it need not be introduced again. */
const WARDEN_SEEN = 'warden';
/** Set once the walk to work has been taken. */
const PROLOGUE_SEEN = 'prologue';

/** One day: up to four districts, each with gates, picks, heat, reinforcements and a boss, and how it ended. */
export class Run {
  phase: Phase = 'play';
  outcome: Outcome | null = null;
  /** Which district, and which of its blocks. */
  district = 0;
  stage = 0;
  layout!: DistrictLayout;
  heat!: Heat;
  gates: Gate[] = [];
  readonly menu = new PickMenu();
  readonly lab: Lab;
  prologue: Prologue | null = null;
  wake: WakeScene | null = null;
  banner: Banner = { title: '', text: '', id: 0 };
  time = 0;
  kills = 0;
  fragments = 0;
  boss: Boss | Warden | null = null;
  warden: Warden | null = null;
  trains: Trains | null = null;
  strikes: Strikes | null = null;

  private spawnTimer = HEAT.spawnInterval[0];
  private stockTimer = STOCK_EVERY;
  private readonly strays = new Map<Enemy, number>();
  /** Waiting to appear, one each frame. */
  private arriving: [string, Vector3][] = [];
  /** The boss is down, or the run is over: seconds until the next screen. */
  private winding = 0;
  private guard = 0;
  private visit = 0;
  private introduce: boolean;
  private reminded = false;
  private readonly off: () => void;

  constructor(
    private readonly game: Game,
    private readonly random: Random,
    /** Scenes before and a lab after. Without them one run follows straight after another. */
    private readonly loop: boolean,
    /** The first run of all begins with a walk. */
    private readonly opening = false,
  ) {
    const { events, director, profile } = game;
    this.off = events.on('death', ({ kind, entity }) => this.onDeath(kind, entity));
    director.onCall = (count, below) => this.call(count, below);
    director.barriers = () => this.gates.filter((g) => !g.open).map((g) => g.box);
    this.introduce = !profile.knows(WARDEN_SEEN);
    this.menu.rerolls = profile.level('reroll');
    this.lab = new Lab(profile);
  }

  get segment(): Segment {
    return this.layout.segments[this.stage];
  }

  /** The gate at the end of the current block; none in the boss arena. */
  get gate(): Gate | undefined {
    return this.gates[this.stage];
  }

  /** Nothing the player does matters any more, for now. */
  get settled(): boolean {
    return this.winding > 0 || this.outcome !== null;
  }

  get last(): boolean {
    return this.district === DISTRICTS.length - 1;
  }

  get stats(): RunStats {
    return { time: this.time, kills: this.kills, heat: this.heat.value, fragments: this.fragments };
  }

  get objective(): string {
    if (this.settled || this.prologue) return '';
    const { boss } = this;
    if (this.segment.boss) {
      if (boss instanceof Warden && boss.broken) return boss.loose ? 'Throw it off the bridge' : 'Hold grab to tear it loose';
      return boss?.alive ? `Defeat the ${boss.info.name.replace(/^The /, '')}` : '';
    }
    const left = this.gate?.locksLeft ?? 0;
    if (left === 0) return 'Get through the gate';
    return `Break the gate locks: ${2 - left} of 2`;
  }

  /** What the tier screen is about. */
  get reward(): { power: (typeof POWERS)[number]; log: string[] } {
    return { power: POWERS[this.game.tier - 1], log: STORY.logs[this.district] ?? [] };
  }

  /** Set up in a new district, whose level and props are already there. */
  arrive(layout: DistrictLayout, district: number): void {
    this.leave();
    const { game } = this;
    this.layout = layout;
    this.district = district;
    this.stage = 0;
    this.heat = new Heat(layout.def.active);
    this.phase = 'play';
    for (const s of layout.segments) {
      if (s.boss) continue;
      const gate = new Gate(game.scene, s.gateZ, game.materials.surface);
      for (const [x, y, z] of s.locks) gate.locks.push(game.spawnProp('lock', new Vector3(x, y, z)));
      this.gates.push(gate);
    }
    const { trains } = layout.def;
    if (trains) this.trains = new Trains(game, trains, layout.level.bounds.maxZ);
    if (district === 0 && this.opening && !game.profile.knows(PROLOGUE_SEEN)) {
      // Nobody is after the player yet.
      this.prologue = new Prologue(game);
      this.phase = 'prologue';
      return;
    }
    this.begin();
  }

  private begin(): void {
    const { game, layout, district } = this;
    this.enter();
    this.announce(district === 0 ? this.segment.block.name : layout.def.name, layout.def.arrival);
    if (district === 0 && this.loop) {
      this.wake = new WakeScene(game, game.profile.scene);
      this.phase = 'wake';
    }
  }

  private faint(): void {
    const { player, camera, level, profile } = this.game;
    this.prologue = null;
    this.phase = 'play';
    profile.learn(PROLOGUE_SEEN);
    player.reset(Vector3.FromArray(level.def.playerStart));
    camera.reset();
    this.begin();
    this.game.settle();
  }

  update(dt: number): void {
    const { game } = this;
    if (this.prologue) {
      if (this.prologue.update(dt)) this.faint();
      return;
    }
    if (this.winding > 0) {
      this.winding -= dt;
      if (this.winding <= 0) this.showResult();
    } else if (!this.outcome) {
      this.time += dt;
      const next = this.arriving.shift();
      if (next) game.director.spawn(...next);
      if (!this.segment.boss) {
        this.heat.tick(dt);
        this.reinforce(dt);
      }
      this.restock(dt);
      this.dropStrays(dt);
      this.strikes?.update(dt);
      this.huntWithWarden(dt);
      this.checkGate();
      if (!game.player.alive) this.end('captured');
    }
    this.trains?.update(dt);
    for (const gate of this.gates) gate.update(dt);
    const { warden } = this;
    if (warden) {
      warden.think(dt, game.director);
      if (warden === this.boss) {
        if (warden.fallen && !this.outcome) this.end('escaped');
      } else {
        // The one that hunts gives up once it has been beaten down.
        if (warden.broken) warden.leave();
        if (warden.gone) this.dismissWarden();
      }
    }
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
        this.phase = 'play';
        this.game.camera.reset();
        break;
      case 'pick':
        this.updatePick(dt);
        break;
      case 'tier':
        if (confirmed) this.game.travel(this.district + 1);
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

  /** Call it a day: what was gathered is kept. */
  giveUp(): void {
    if (this.outcome) return;
    this.prologue = null;
    this.wake = null;
    this.end('captured');
    this.winding = 0;
    this.showResult();
  }

  /** Debug and tests: break the current locks as if they had been hit. */
  breakLocks(): void {
    for (const lock of this.gate?.locks ?? []) if (lock.alive) this.game.destroy(lock);
  }

  callWarden(at?: Vector3): Warden {
    if (this.warden) return this.warden;
    const { game } = this;
    const ground = at ?? this.openSpot(game.player.position, 9, 15);
    this.warden = game.entities.add(new Warden(game.physics, game.views, WARDEN, ground, game.tier >= POWERS.length));
    game.profile.learn(WARDEN_SEEN);
    return this.warden;
  }

  dispose(): void {
    this.off();
    this.leave();
    this.game.director.onCall = undefined;
    this.game.director.barriers = () => [];
  }

  /** Take down what belongs to the district rather than to the run. */
  private leave(): void {
    for (const gate of this.gates) gate.dispose();
    this.gates = [];
    this.trains?.dispose();
    this.strays.clear();
    this.arriving = [];
    this.trains = this.strikes = this.boss = this.warden = null;
    this.visit = 0;
  }

  /** `gradually` when play goes on meanwhile: a whole block of people at once would be felt as a hitch. */
  private enter(gradually = false): void {
    const { segment, game } = this;
    const { block, startZ } = segment;
    const waiting = block.enemies.slice(0, this.layout.def.waiting[this.stage]);
    for (const [type, x, z, floor = 0] of waiting as [string, number, number, number?][]) {
      const at = new Vector3(x, floor, startZ + z);
      if (type === 'warden') {
        this.dismissWarden();
        this.boss = this.callWarden(at);
        continue;
      }
      if (gradually && !segment.boss) {
        this.arriving.push([type, at]);
        continue;
      }
      const enemy = game.director.spawn(type, at);
      if (enemy instanceof Boss) this.boss = enemy;
    }
    this.spawnTimer = this.heat.interval;
    const foresight = MEMORY + (game.profile.level('recall') > 0 ? RECALL : 0);
    this.strikes = new Strikes(game, block.id, block.strikes ?? [], startZ, foresight, () => {
      if (this.reminded) return;
      this.reminded = true;
      this.announce('You remember this', 'Violet marks what happened here last time');
    });
  }

  private onDeath(kind: string, entity: Entity | undefined): void {
    if (kind === 'enemy' && entity) {
      if (!this.settled) {
        this.kills++;
        // A boss can call for more people for ever; they are worth nothing.
        if (!this.segment.boss) this.fragments += this.heat.value >= HOT ? 2 : 1;
        if (entity instanceof Enemy && !this.game.modifiers.has('cool')) this.heat.add(entity.def.heat * (this.layout.def.heatRate ?? 1));
      }
      if (entity === this.boss && !this.outcome) {
        this.fragments += FRAGMENTS.boss;
        this.winding = WIND_DOWN.boss;
        this.standDown();
      }
    }
    if (kind === 'prop' && entity && this.gate?.locks.includes(entity)) {
      this.game.events.emit('gate', { point: entity.position.clone() });
      if (this.gate.locksLeft === 0) {
        this.gate.open = true;
        this.announce('Gate open', 'Move');
      }
    }
  }

  private checkGate(): void {
    const { gate, game } = this;
    if (!gate?.open || game.player.position.z < gate.z + PASSED) return;
    gate.open = false;
    this.stage++;
    this.fragments += FRAGMENTS.block;
    // Whoever was left on the other side is out of the run.
    for (const e of [...game.director.list]) {
      if (!e.held && e.position.z < gate.z) game.director.remove(e);
    }
    this.enter(true);
    if (this.boss) {
      this.announce(this.boss.info.name, this.boss.info.hint);
      return;
    }
    if (this.introduce) {
      this.introduce = false;
      this.visit = WARDEN_VISIT;
    }
    this.offer();
    this.phase = 'pick';
  }

  private offer(): void {
    const { modifiers, profile, tier } = this.game;
    const owned = modifiers.list;
    const pool = MODIFIERS.filter((m) => !owned.includes(m) && profile.unlocked(m.volume) && tier >= (m.tier ?? 1));
    // Other cards than those just turned down, as long as there are enough.
    const fresh = pool.filter((m) => !this.menu.options.includes(m));
    const count = 3 + profile.level('choice');
    this.menu.open(draw(fresh.length >= count ? fresh : pool, count, this.random));
    if (this.menu.options.length === 0) this.phase = 'play';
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
      this.announce(this.segment.block.name, pick?.name ?? '');
    }
  }

  private huntWithWarden(dt: number): void {
    if (this.boss instanceof Warden) return;
    if (this.visit > 0) {
      if (!this.warden) {
        const p = this.game.player.position;
        this.callWarden(this.openSpot(new Vector3(0, 0, p.z + 15), 0, 7));
        this.announce('The Warden', 'Nothing here can hurt it. Run, or come back stronger.');
      }
      this.visit -= dt;
      if (this.visit <= 0 && !this.heat.full) this.warden?.leave();
      return;
    }
    if (this.heat.full && !this.warden) {
      this.callWarden();
      this.announce('Heat 100: the Warden', 'It will not stop. Get out of the district.');
    }
  }

  private dismissWarden(): void {
    if (this.warden) this.game.entities.remove(this.warden);
    this.warden = null;
  }

  /** Whoever got shut out would count as an opponent for ever, and keep others from coming. */
  private dropStrays(dt: number): void {
    const { director } = this.game;
    const line = this.segment.startZ - STRAY_BEHIND;
    for (const e of [...director.list]) {
      if (e.held || !e.alive || e === this.boss || e.position.z > line) this.strays.delete(e);
      else {
        const seconds = (this.strays.get(e) ?? 0) + dt;
        this.strays.set(e, seconds);
        if (seconds < STRAY_TIME) continue;
        this.strays.delete(e);
        director.remove(e);
      }
    }
  }

  /** When nearly everything has been thrown away, more falls from above. */
  private restock(dt: number): void {
    this.stockTimer -= dt;
    if (this.stockTimer > 0) return;
    this.stockTimer = STOCK_EVERY;
    const { game } = this;
    if (this.gate?.open) return;
    const { startZ } = this.segment;
    let left = 0;
    for (const e of game.entities.all) if (e.kind === 'prop' && e.position.z > startZ && game.grab.canLift(e)) left++;
    for (; left < STOCK_LEAST; left++) {
      const at = this.openSpot(game.player.position, 4, 13);
      at.y = game.director.dropHeight;
      game.spawnProp(STOCK[Math.floor(this.random() * STOCK.length)], at);
    }
  }

  private reinforce(dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = this.heat.interval;
    if (this.game.director.aliveCount < this.heat.wanted) this.dropIn(pickWeighted(this.segment.block.mix, this.random));
  }

  private call(count: number, below: number): boolean {
    const others = this.game.director.aliveCount - (this.boss instanceof Warden ? 0 : 1);
    if (this.settled || others >= below) return false;
    for (let i = 0; i < count; i++) this.dropIn(pickWeighted(this.segment.block.mix, this.random));
    return true;
  }

  private dropIn(type: string): void {
    const { player, director } = this.game;
    const spots = this.segment.block.spawns
      .map(([x, z]) => new Vector3(x + (this.random() - 0.5) * 2, 0, this.segment.startZ + z))
      .filter((p) => director.isClear(p));
    if (spots.length === 0) return;
    // Overlapping fields would leave nowhere to fight from.
    if (type === 'suppressor' && [...director.list].filter((e) => e.type === type && e.alive).length >= SUPPRESSORS) type = 'agent';
    const far = spots.filter((p) => Vector3.Distance(p, player.position) > HEAT.spawnMinDistance);
    const from = far.length > 0 ? far : spots;
    director.dropIn(type, from[Math.floor(this.random() * from.length)]);
  }

  /** Open ground between two distances from a point, inside the current block. */
  private openSpot(from: Vector3, min: number, max: number): Vector3 {
    const { startZ, gateZ } = this.segment;
    const { deck, halfWidth } = this.layout.def;
    const side = (deck ?? halfWidth) - 4;
    const cells = this.game.flow.freeCells().filter((c) => {
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      return d >= min && d <= max && c.y < 0.6 && Math.abs(c.x) < side && c.z > startZ + 4 && c.z < gateZ - 4;
    });
    return cells[Math.floor(this.random() * cells.length)] ?? new Vector3(0, 0, (startZ + gateZ) / 2);
  }

  /** The boss is beaten: everyone else gives up. */
  private standDown(): void {
    const { game } = this;
    game.abilities.cancelAll();
    for (const e of game.director.list) if (e.alive && e !== this.boss) e.tumble();
    if (this.warden !== this.boss) this.warden?.leave();
  }

  private end(outcome: Outcome): void {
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

  private showResult(): void {
    this.guard = SCREEN_GUARD;
    if (this.outcome) {
      this.phase = 'over';
      return;
    }
    this.game.setTier(this.game.tier + 1);
    this.phase = 'tier';
  }

  private announce(title: string, text: string): void {
    this.banner = { title, text, id: this.banner.id + 1 };
  }
}

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Random } from '../core/random';
import { DISTRICTS, STORY, TREES, type PowerDef } from '../data';
import { Boss } from '../entities/Boss';
import type { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import type { Game } from '../Game';
import type { DistrictLayout, Segment } from '../world/District';
import { Gate } from '../world/Gate';
import { MEMORY, Strikes } from '../world/Strikes';
import { Trains } from '../world/Trains';
import { Day, FRAGMENTS, WARDEN_SEEN, WIND_DOWN, type Mark } from './Day';
import { Heat } from './Heat';
import { Prologue } from './Prologue';
import { WakeScene } from './WakeScene';

const WARDEN_VISIT = 7;
const PASSED = 1.6;
const RECALL = 3;
/** Anyone this long behind the block's entrance will not find a way back. */
const STRAY_TIME = 14;
const STRAY_BEHIND = 6;
/** Set once the walk to work has been taken. */
const PROLOGUE_SEEN = 'prologue';

/** One day: up to four districts, each with gates, picks, heat, reinforcements and a boss, and how it ended. */
export class Run extends Day {
  /** Which district, and which of its blocks. */
  district = 0;
  stage = 0;
  layout!: DistrictLayout;
  gates: Gate[] = [];
  trains: Trains | null = null;
  strikes: Strikes | null = null;

  private readonly strays = new Map<Enemy, number>();
  /** Waiting to appear, one each frame. */
  private arriving: [string, Vector3][] = [];
  private visit = 0;
  private introduce: boolean;
  private reminded = false;
  constructor(
    game: Game,
    random: Random,
    loop: boolean,
    /** The first run of all begins with a walk. */
    private readonly opening = false,
  ) {
    super(game, random, loop);
    game.director.barriers = () => this.gates.filter((g) => !g.open).map((g) => g.box);
    this.introduce = !game.profile.knows(WARDEN_SEEN);
  }

  get segment(): Segment {
    return this.layout.segments[this.stage];
  }

  /** The gate at the end of the current block; none in the boss arena. */
  get gate(): Gate | undefined {
    return this.gates[this.stage];
  }

  get last(): boolean {
    return this.district === DISTRICTS.length - 1;
  }

  override get objective(): string {
    if (this.settled || this.prologue) return '';
    const { boss } = this;
    if (this.segment.boss) {
      if (boss instanceof Warden && boss.broken) return this.finisher(boss);
      return boss?.alive ? `Defeat the ${boss.info.name.replace(/^The /, '')}` : '';
    }
    const left = this.gate?.locksLeft ?? 0;
    if (left === 0) return 'Get through the gate';
    return `Break the gate locks: ${2 - left} of 2`;
  }

  override get place(): string {
    return `${this.layout.def.name}, ${this.segment.block.name}`;
  }

  override get ending(): string[] {
    return STORY.ending;
  }

  override get marks(): Mark[] {
    const { gate } = this;
    if (!gate || this.outcome) return [];
    const locks = gate.locks.filter((l) => l.alive);
    return locks.length > 0 ? locks.map((l) => ({ at: l.position, exit: false })) : [{ at: new Vector3(0, 2.4, gate.z), exit: true }];
  }

  override get locksLeft(): number | null {
    return this.gate?.locksLeft ?? null;
  }

  protected readonly stock = ['crate', 'heavyCrate', 'crate', 'barrel'];

  protected override get mix(): Record<string, number> {
    return this.segment.block.mix;
  }

  protected override get middle(): Vector3 {
    return new Vector3(0, 0, (this.segment.startZ + this.segment.gateZ) / 2);
  }

  protected override get needsStock(): boolean {
    return super.needsStock && !this.gate?.open;
  }

  protected override landings(): Vector3[] {
    return this.segment.block.spawns.map(([x, z]) => new Vector3(x + (this.random() - 0.5) * 2, 0, this.segment.startZ + z));
  }

  protected override within(p: Vector3): boolean {
    return p.z > this.segment.startZ;
  }

  protected override includes(p: Vector3): boolean {
    const { startZ, gateZ } = this.segment;
    const { deck, halfWidth } = this.layout.def;
    return Math.abs(p.x) < (deck ?? halfWidth) - 4 && p.z > startZ + 4 && p.z < gateZ - 4;
  }

  protected override onwards(): void {
    this.game.travel(this.district + 1);
  }

  protected override onPicked(name: string): void {
    this.announce(this.segment.block.name, name);
  }

  /** What the tier screen is about. */
  get reward(): { power: PowerDef; log: string[] } {
    return { power: TREES[this.game.tree].tiers[this.game.tier - 1], log: STORY.logs[this.district] ?? [] };
  }

  /** Set up in a new district, whose level and props are already there. */
  arrive(layout: DistrictLayout, district: number): void {
    this.leave();
    const { game } = this;
    this.layout = layout;
    this.district = district;
    this.stage = 0;
    this.heat = new Heat(layout.def.active);
    this.heatRate = layout.def.heatRate ?? 1;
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
    } else if (district === 0) this.dawn();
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

  override update(dt: number): void {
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
      warden.think(dt * warden.pace, game.director);
      if (warden === this.boss) {
        if (warden.fallen && !this.outcome) this.end('escaped');
        if (warden.apart) this.dismissWarden();
      } else {
        // The one that hunts gives up once it has been beaten down.
        if (warden.broken) warden.leave();
        if (warden.gone) this.dismissWarden();
      }
    }
  }

  /** Debug and tests: break the current locks as if they had been hit. */
  override breakLocks(): void {
    for (const lock of this.gate?.locks ?? []) if (lock.alive) this.game.destroy(lock);
  }

  override dispose(): void {
    super.dispose();
    this.leave();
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

  protected override onDeath(kind: string, entity: Entity | undefined): void {
    super.onDeath(kind, entity);
    if (kind === 'enemy' && entity && entity === this.boss && !this.outcome) {
      this.fragments += FRAGMENTS.boss;
      this.winding = WIND_DOWN.boss;
      this.standDown();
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
    this.choose();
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
    this.hunt('It will not stop. Get out of the district.');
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

}

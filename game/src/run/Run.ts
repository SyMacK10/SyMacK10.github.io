import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { draw, pickWeighted, type Random } from '../core/random';
import { DISTRICT_1, HEAT, MODIFIERS, WARDEN } from '../data';
import { Captain } from '../entities/Captain';
import { Enemy } from '../entities/Enemy';
import type { Entity } from '../entities/Entity';
import { Warden } from '../entities/Warden';
import type { Game } from '../Game';
import type { DistrictLayout, Segment } from '../world/District';
import { Gate } from '../world/Gate';
import { Heat } from './Heat';
import { PickMenu } from './PickMenu';

export type Phase = 'play' | 'pick' | 'over';
export type Outcome = 'captured' | 'cleared';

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
}

const PICK_HEAL = 35;
/** After the boss falls, or the player does, how long the world keeps moving. */
const END_DELAY: Record<Outcome, number> = { cleared: 2.4, captured: 1.5 };
/** Presses made in the last moments of play should not dismiss the result. */
const RESULT_GUARD = 0.6;
const WARDEN_VISIT = 7;
const PASSED = 1.6;

/** One attempt at the district: gates, picks, heat, reinforcements, the boss, and how it ended. */
export class Run {
  phase: Phase = 'play';
  outcome: Outcome | null = null;
  stage = 0;
  readonly heat = new Heat();
  readonly gates: Gate[] = [];
  readonly menu = new PickMenu();
  banner: Banner = { title: '', text: '', id: 0 };
  time = 0;
  kills = 0;
  captain: Captain | null = null;
  warden: Warden | null = null;

  private spawnTimer = HEAT.spawnInterval[0];
  private endTimer = 0;
  private guard = 0;
  private visit = 0;
  private readonly off: () => void;

  constructor(
    private readonly game: Game,
    readonly layout: DistrictLayout,
    private readonly random: Random,
    /** The Warden shows itself once per sitting, on the way into the second block. */
    private introduce: boolean,
  ) {
    const { events, director } = game;
    this.off = events.on('death', ({ kind, entity }) => this.onDeath(kind, entity));
    director.onCall = (count, below) => this.call(count, below);
    director.barriers = () => this.gates.filter((g) => !g.open).map((g) => g.box);
  }

  get segment(): Segment {
    return this.layout.segments[this.stage];
  }

  /** The gate at the end of the current block; none in the boss arena. */
  get gate(): Gate | undefined {
    return this.gates[this.stage];
  }

  get introduced(): boolean {
    return !this.introduce;
  }

  get stats(): RunStats {
    return { time: this.time, kills: this.kills, heat: this.heat.value };
  }

  get objective(): string {
    if (this.segment.boss) return this.captain?.alive ? 'Defeat the Riot Captain' : '';
    const left = this.gate?.locksLeft ?? 0;
    if (left === 0) return 'Get through the gate';
    return `Break the gate locks: ${2 - left} of 2`;
  }

  start(): void {
    const { game } = this;
    for (const s of this.layout.segments) {
      if (s.boss) continue;
      const gate = new Gate(game.scene, s.gateZ, game.surface);
      for (const [x, y, z] of s.locks) gate.locks.push(game.spawnProp('lock', new Vector3(x, y, z)));
      this.gates.push(gate);
    }
    this.enter();
    this.announce(this.segment.block.name, 'Throw something heavy at the red locks to open the gate');
  }

  update(dt: number): void {
    const { game } = this;
    if (this.outcome) {
      this.endTimer -= dt;
      if (this.endTimer <= 0 && this.phase === 'play') {
        this.phase = 'over';
        this.guard = RESULT_GUARD;
      }
    } else {
      this.time += dt;
      if (!this.segment.boss) {
        this.heat.tick(dt);
        this.reinforce(dt);
      }
      this.huntWithWarden(dt);
      this.checkGate();
      if (!game.player.alive) this.end('captured');
    }
    for (const gate of this.gates) gate.update(dt);
    if (this.warden) {
      this.warden.think(dt, game.director);
      if (this.warden.gone) this.dismissWarden();
    }
  }

  /** Runs instead of the simulation while a menu is up. */
  updateMenu(dt: number): void {
    const { input } = this.game;
    if (this.phase === 'over') {
      this.guard -= dt;
      if (this.guard <= 0 && input.pressed('confirm')) this.game.reset();
      return;
    }
    const pick = this.menu.update(dt, input);
    if (!pick) return;
    this.game.modifiers.add(pick.id);
    this.game.player.heal(PICK_HEAL);
    this.phase = 'play';
    this.announce(this.segment.block.name, pick.name);
  }

  /** Debug and tests: break the current locks as if they had been hit. */
  breakLocks(): void {
    for (const lock of this.gate?.locks ?? []) if (lock.alive) this.game.destroy(lock);
  }

  callWarden(at?: Vector3): Warden {
    if (this.warden) return this.warden;
    const { game } = this;
    const p = game.player.position;
    const ground = at ?? this.openSpot(p, 9, 15);
    this.warden = game.entities.add(new Warden(game.physics, game.views, WARDEN, ground));
    return this.warden;
  }

  dispose(): void {
    this.off();
    for (const gate of this.gates) gate.dispose();
    this.game.director.onCall = undefined;
    this.game.director.barriers = () => [];
  }

  private enter(): void {
    const { segment, game } = this;
    const waiting = segment.block.enemies.slice(0, DISTRICT_1.waiting[this.stage]);
    for (const [type, x, z, floor = 0] of waiting as [string, number, number, number?][]) {
      const enemy = game.director.spawn(type, new Vector3(x, floor, segment.startZ + z));
      if (enemy instanceof Captain) this.captain = enemy;
    }
    this.spawnTimer = this.heat.interval;
  }

  private onDeath(kind: string, entity: Entity | undefined): void {
    if (kind === 'enemy' && entity) {
      if (!this.outcome) {
        this.kills++;
        if (entity instanceof Enemy && !this.game.modifiers.has('cool')) this.heat.add(entity.def.heat);
      }
      if (entity === this.captain) this.end('cleared');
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
    // Whoever was left on the other side is out of the run.
    for (const e of [...game.director.list]) {
      if (!e.held && e.position.z < gate.z) game.director.remove(e);
    }
    this.enter();
    if (this.segment.boss) {
      this.announce('Riot Captain', 'His shield stops everything from the front. Make him charge into a wall.');
      return;
    }
    if (this.introduce) {
      this.introduce = false;
      this.visit = WARDEN_VISIT;
    }
    const owned = game.modifiers.list;
    this.menu.open(draw(MODIFIERS.filter((m) => !owned.includes(m)), 3, this.random));
    this.phase = 'pick';
  }

  private huntWithWarden(dt: number): void {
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

  private reinforce(dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = this.heat.interval;
    if (this.game.director.aliveCount < this.heat.wanted) this.dropIn(pickWeighted(this.segment.block.mix, this.random));
  }

  private call(count: number, below: number): boolean {
    if (this.outcome || this.game.director.aliveCount - 1 >= below) return false;
    for (let i = 0; i < count; i++) this.dropIn(pickWeighted(this.segment.block.mix, this.random));
    return true;
  }

  private dropIn(type: string): void {
    const { player, director } = this.game;
    const spots = this.segment.block.spawns
      .map(([x, z]) => new Vector3(x + (this.random() - 0.5) * 2, 0, this.segment.startZ + z))
      .filter((p) => director.isClear(p));
    if (spots.length === 0) return;
    const far = spots.filter((p) => Vector3.Distance(p, player.position) > HEAT.spawnMinDistance);
    const from = far.length > 0 ? far : spots;
    director.dropIn(type, from[Math.floor(this.random() * from.length)]);
  }

  /** Open ground between two distances from a point, inside the current block. */
  private openSpot(from: Vector3, min: number, max: number): Vector3 {
    const { startZ, gateZ } = this.segment;
    const cells = this.game.flow.freeCells().filter((c) => {
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      return d >= min && d <= max && c.y < 0.6 && Math.abs(c.x) < 15 && c.z > startZ + 4 && c.z < gateZ - 4;
    });
    return cells[Math.floor(this.random() * cells.length)] ?? new Vector3(0, 0, (startZ + gateZ) / 2);
  }

  private end(outcome: Outcome): void {
    if (this.outcome) return;
    this.outcome = outcome;
    this.endTimer = END_DELAY[outcome];
    this.game.abilities.cancelAll();
    if (outcome === 'cleared') {
      for (const e of this.game.director.list) if (e.alive && e !== this.captain) e.tumble();
      this.warden?.leave();
    }
  }

  private announce(title: string, text: string): void {
    this.banner = { title, text, id: this.banner.id + 1 };
  }
}

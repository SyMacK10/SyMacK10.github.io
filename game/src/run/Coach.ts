import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HINTS, type HintId, type TreeId } from '../data';
import type { Entity } from '../entities/Entity';
import type { Game } from '../Game';

interface Lesson {
  id: HintId;
  /** Worth saying now. */
  when: () => boolean;
  /** The player has done it. Without this, being shown for a while is enough. */
  done?: () => boolean;
  /** Longest it stays up, in seconds. */
  most?: number;
  /** Something to point at. */
  point?: () => Vector3 | null;
}

const READ = 6;
/** Between two hints, and before the first. */
const GAP = 0.8;
const CLOSE = 16;
const HURT = 0.45;
const WARM = 18;

/** Teaches each control once, when it is first of use, and never again: what was learned is kept with the progress. */
export class Coach {
  /** What to say now, and where it is. */
  hint: HintId | null = null;
  point: Vector3 | null = null;

  private shown = 0;
  private gap = GAP;
  private walked = 0;
  private turned = 0;
  private lastYaw = 0;
  private readonly seen = new Set<string>();
  private readonly lessons: Lesson[];

  constructor(private readonly game: Game) {
    const { events, grab, player } = game;
    const after = (event: 'grab' | 'throw' | 'gate' | 'shove' | 'dodge') => events.on(event, () => this.seen.add(event));
    for (const event of ['throw', 'gate', 'shove', 'dodge'] as const) after(event);
    events.on('grab', ({ entity }) => {
      this.seen.add('grab');
      if (entity.kind === 'enemy') this.seen.add('people');
    });
    for (const event of ['singularity', 'strike', 'dash', 'bolt', 'attune', 'cataclysm'] as const) events.on(event, () => this.seen.add(event));
    events.on('tempo', () => this.seen.add('tempo'));
    events.on('timestop', () => this.seen.add('stop'));
    events.on('reaction', () => this.seen.add('react'));

    const run = () => game.day;
    const walking = () => run()?.phase === 'prologue';
    const fighting = () => run()?.phase === 'play' && !run()?.settled;
    const knows = (id: HintId) => game.profile.knows(key(id));
    /** In a fight, with these powers and this far up. */
    const has = (tree: TreeId, tier = 1) => fighting() && game.tree === tree && game.tier >= tier;
    this.lessons = [
      { id: 'move', when: walking, done: () => this.walked > 1.5 },
      { id: 'look', when: walking, done: () => this.turned > 0.5 },
      { id: 'grab', when: () => has('gravity') && !grab.held, done: () => this.seen.has('grab'), point: () => this.nearest() },
      { id: 'throw', when: () => fighting() && grab.held !== null, done: () => this.seen.has('throw') },
      { id: 'dodge', when: () => fighting() && player.health < player.maxHealth * 0.9, done: () => this.seen.has('dodge'), most: 12 },
      { id: 'strike', when: () => has('time'), done: () => this.seen.has('strike'), most: 20 },
      { id: 'bolt', when: () => has('elements'), done: () => this.seen.has('bolt'), most: 20 },
      { id: 'strikeLocks', when: () => has('time') && knows('strike') && (run()?.locksLeft ?? 0) > 0, done: () => this.seen.has('gate'), most: 10 },
      { id: 'boltLocks', when: () => has('elements') && knows('bolt') && (run()?.locksLeft ?? 0) > 0, done: () => this.seen.has('gate'), most: 10 },
      { id: 'locks', when: () => has('gravity') && knows('throw') && (run()?.locksLeft ?? 0) > 0, done: () => this.seen.has('gate'), most: 10 },
      { id: 'burst', when: () => has('gravity', 2), done: () => this.seen.has('shove') || game.burst.active, most: 14 },
      { id: 'hover', when: () => has('gravity', 3), done: () => player.hover !== null, most: 14 },
      { id: 'singularity', when: () => has('gravity', 4), done: () => this.seen.has('singularity'), most: 14 },
      { id: 'tempo', when: () => has('time', 2), done: () => this.seen.has('tempo'), most: 14 },
      { id: 'dash', when: () => has('time', 3), done: () => this.seen.has('dash'), most: 14 },
      { id: 'stop', when: () => has('time', 4), done: () => this.seen.has('stop'), most: 14 },
      { id: 'cast', when: () => has('elements', 2), done: () => game.tree === 'elements' && game.tier >= 2 && game.abilities.get(1)?.ready !== 1, most: 14 },
      { id: 'surge', when: () => has('elements', 3), done: () => player.dashing && game.tree === 'elements', most: 14 },
      { id: 'turn', when: () => has('elements', 3), done: () => this.seen.has('attune'), most: 14 },
      { id: 'react', when: () => has('elements', 4) && knows('turn'), done: () => this.seen.has('react') },
      { id: 'cataclysm', when: () => has('elements', 4), done: () => this.seen.has('cataclysm'), most: 14 },
      { id: 'riot', when: () => has('gravity') && this.near('riot') },
      { id: 'shields', when: () => has('time') && this.near('riot') },
      { id: 'hurt', when: () => fighting() && player.health < player.maxHealth * HURT },
      { id: 'heavy', when: () => has('gravity') && grab.target?.weight !== undefined && !grab.canLift(grab.target) && !grab.held },
      { id: 'people', when: () => has('gravity') && knows('locks') && grab.target?.kind === 'enemy', done: () => this.seen.has('people'), most: READ },
      { id: 'heat', when: () => fighting() && (run()?.heat.value ?? 0) > WARM },
      { id: 'lock', when: () => fighting() && (game.run?.stage ?? 0) > 0, done: () => game.lockOn.target !== null, most: 10 },
    ];
  }

  update(dt: number): void {
    const { player, camera, profile } = this.game;
    this.walked += Math.hypot(player.velocity.x, player.velocity.z) * dt;
    this.turned += Math.min(0.5, Math.abs(camera.yaw - this.lastYaw));
    this.lastYaw = camera.yaw;

    const left = this.lessons.filter((l) => !profile.knows(key(l.id)));
    // Something done without being told need not be taught.
    for (const l of left) if (l.done?.() && (l.id !== this.hint || this.shown > GAP)) this.learn(l.id);
    const now = left.find((l) => !profile.knows(key(l.id)) && l.when());
    this.gap -= dt;
    if (!now || (now.id !== this.hint && this.gap > 0)) {
      this.show(null);
      return;
    }
    this.show(now.id);
    this.shown += dt;
    this.point = now.point?.() ?? null;
    if (this.shown > (now.most ?? (now.done ? Infinity : READ))) this.learn(now.id);
  }

  private show(id: HintId | null): void {
    if (id === this.hint) return;
    if (this.hint) this.gap = GAP;
    this.hint = id;
    this.shown = 0;
    this.point = null;
  }

  private learn(id: HintId): void {
    this.game.profile.learn(key(id));
    if (this.hint === id) this.show(null);
  }

  private near(type: string): boolean {
    return [...this.game.director.list].some((e) => e.type === type && e.alive && this.distance(e) < CLOSE);
  }

  private distance(e: Entity): number {
    return Vector3.Distance(e.position, this.game.player.position);
  }

  /** The closest thing to throw, in front of the player if there is one. */
  private nearest(): Vector3 | null {
    const { entities, grab, camera, player } = this.game;
    let best: Entity | null = null;
    let least = CLOSE * 2;
    for (const e of entities.all) {
      if (e.kind !== 'prop' || !e.grabbable || !grab.canLift(e)) continue;
      const ahead = Vector3.Dot(e.position.subtract(player.position), camera.forward) > 0;
      const d = this.distance(e) + (ahead ? 0 : 10);
      if (d < least) [best, least] = [e, d];
    }
    return best?.getBox().center.clone() ?? null;
  }
}

const key = (id: HintId): string => `hint:${id}`;

/** A hint's words, with the controls called by the names they have on this device. */
export function hintText(id: HintId, names: Record<string, string>): string {
  const text = HINTS[id].replace(/\{(\w+)\}/g, (_, action: string) => names[action] ?? action);
  return text[0].toUpperCase() + text.slice(1);
}

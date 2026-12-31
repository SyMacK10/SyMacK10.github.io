import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01, lerp } from '../core/math';
import type { Entity } from '../entities/Entity';
import type { Game } from '../Game';

const LINE_TIME = 3.6;
const PER_LETTER = 0.022;
/** The hero gets up during the last seconds. */
const RISE = 2.2;
const SKIP_GUARD = 0.4;
/** While the hero is out, their power is not: loose things nearby hang in the air. */
const ADRIFT = { reach: 40, heaviest: 200, height: [0.5, 2.4], fall: 0.55 };

interface Drifter {
  entity: Entity;
  y: number;
  height: number;
  phase: number;
}

/** The start of every day: the hero comes round in the street, and a little more comes back to them. */
export class WakeScene {
  private time = 0;
  private readonly ends: number[];
  private readonly total: number;
  private readonly drifters: Drifter[];

  constructor(
    private readonly game: Game,
    readonly lines: readonly string[],
  ) {
    let end = 0.8;
    this.ends = lines.map((line) => (end += LINE_TIME + line.length * PER_LETTER));
    this.total = end + 0.6;
    const [low, high] = ADRIFT.height;
    this.drifters = [...game.entities.all]
      .filter((e) => e.kind === 'prop' && e.grabbable && e.mass < ADRIFT.heaviest && Vector3.Distance(e.position, game.player.position) < ADRIFT.reach)
      .map((entity, i) => ({ entity, y: entity.view.mesh.position.y, height: lerp(low, high, (i * 0.618) % 1), phase: i * 1.7 }));
  }

  /** The line on screen, and how visible it is. */
  get caption(): { text: string; alpha: number } {
    const i = this.ends.findIndex((end) => this.time < end);
    if (i < 0) return { text: '', alpha: 0 };
    const start = this.ends[i - 1] ?? 0.4;
    return { text: this.lines[i], alpha: clamp01((this.time - start) * 2) * clamp01((this.ends[i] - this.time) * 2.5) };
  }

  /** Black at first, as eyes open. */
  get dark(): number {
    return 1 - clamp01((this.time - 0.2) / 1.6);
  }

  /** True when it is over. */
  update(dt: number): boolean {
    this.time += dt;
    const { game } = this;
    const { player, input } = game;
    const left = this.total - this.time;
    player.setAlpha(1);
    player.look.lie(dt, left < RISE);
    const over = left <= 0 || (this.time > SKIP_GUARD && input.pressed('confirm'));
    this.drift(over ? -1 : left - RISE * 0.5);

    const k = clamp01(this.time / this.total);
    const t = k * k * (3 - 2 * k);
    const angle = Math.PI * lerp(1.35, 0.98, t);
    const reach = lerp(2.1, 4.6, t);
    const feet = player.position.add(new Vector3(0, -player.halfHeight, 0));
    const from = feet.add(new Vector3(Math.sin(angle) * reach, lerp(2.6, 1.9, t), Math.cos(angle) * reach));
    game.camera.film(from, feet.add(new Vector3(0, lerp(0.15, 1.2, t), 0)));
    return over;
  }

  /** Only what is seen moves: the bodies themselves wait on the ground. `left` is the time until they fall. */
  private drift(left: number): void {
    const up = left > 0 ? 1 : Math.max(0, 1 - (left / ADRIFT.fall) ** 2);
    for (const { entity, y, height, phase } of this.drifters) {
      if (entity.disposed) continue;
      entity.view.mesh.position.y = y + up * (height + Math.sin(this.time * 0.9 + phase) * 0.12);
      entity.view.mesh.computeWorldMatrix(true);
    }
  }
}

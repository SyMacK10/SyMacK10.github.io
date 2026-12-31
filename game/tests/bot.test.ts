import { describe, expect, it } from 'vitest';
import type { Entity } from '../src/entities/Entity';
import { createBot } from './bot';
import { createGame, seedRandom } from './harness';

/** Seconds an enemy may be behind the block's entrance: long enough to be thrown there, get up and walk back. */
const BEHIND_LIMIT = 20;
/** The bot's aim is poor: some locks take it minutes. */
const TIME_LIMIT = 300;
/** RANDOM=7 npm test plays other fights in the same layouts. */
const RANDOM = Number(process.env.RANDOM ?? 0);

/** Long play finds what short tests miss: bodies lost, enemies stranded, a block that cannot be finished. */
describe('a scripted player', () => {
  it.each([[1, 0], [3, 0], [8, 0], [1, 1], [5, 2], [6, 3]])('gets through at least one block without anything leaving the world (seed %i, district %i)', async (seed, district) => {
    seedRandom(RANDOM * 1000 + seed);
    const t = await createGame({ seed, district });
    const { game } = t;
    // Off the bridge, falling is part of it.
    const floor = district === 3 ? -14 : -2;
    const act = createBot(t);
    const run = game.run!;
    const { minX, maxX, maxZ } = game.level.def.bounds;
    const behind = new Map<Entity, number>();
    for (let i = 0; i < 60 * TIME_LIMIT && !run.outcome && run.stage < 2; i++) {
      act();
      game.player.health = game.player.maxHealth;
      game.frame(1 / 60);
      if (i % 30) continue;
      for (const e of game.entities.all) {
        const { x, y, z } = e.position;
        expect(Number.isFinite(x + y + z)).toBe(true);
        if (e.kind === 'enemy' && e.alive && e.type !== 'warden') {
          expect(x > minX - 1 && x < maxX + 1 && z > -1 && z < maxZ + 1 && y > floor, `${e.type} at ${x},${y},${z}`).toBe(true);
          const seconds = z > run.segment.startZ - 6 || e.held ? 0 : (behind.get(e) ?? 0) + 0.5;
          behind.set(e, seconds);
          expect(seconds, `${e.type} left behind`).toBeLessThan(BEHIND_LIMIT);
        }
      }
    }
    expect(run.stage).toBeGreaterThan(0);
    expect(run.kills).toBeGreaterThan(3);
  }, 60_000);

  it('steps 20 enemies and 150 extra props well inside a 60 fps frame', async () => {
    const t = await createGame({ seed: 2 });
    const { game, run } = t;
    game.player.hurt = () => {};
    game.spawnStress();
    run(1);
    const times: number[] = [];
    run(4, () => times.push(performance.now()));
    const frames = times.slice(1).map((x, i) => x - times[i]).sort((a, b) => a - b);
    // Median, and generous: shared machines are slow and noisy.
    expect(frames[Math.floor(frames.length / 2)]).toBeLessThan(12);
    console.info(`stress: median ${frames[frames.length >> 1].toFixed(1)} ms, 99th ${frames[Math.floor(frames.length * 0.99)].toFixed(1)} ms`);
  });
});

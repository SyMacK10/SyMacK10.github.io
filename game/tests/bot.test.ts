import { describe, expect, it } from 'vitest';
import { createBot } from './bot';
import { createGame } from './harness';

/** Long play finds what short tests miss: bodies lost, enemies stranded, a block that cannot be finished. */
describe('a scripted player', () => {
  it.each([1, 3, 8])('gets through at least one block without anything leaving the world (seed %i)', async (seed) => {
    const t = await createGame({ seed });
    const { game } = t;
    const act = createBot(t);
    const run = game.run!;
    const { minX, maxX, maxZ } = game.level.def.bounds;
    for (let i = 0; i < 60 * 150 && !run.outcome && run.stage < 2; i++) {
      act();
      game.player.health = game.player.maxHealth;
      game.frame(1 / 60);
      if (i % 30) continue;
      for (const e of game.entities.all) {
        const { x, y, z } = e.position;
        expect(Number.isFinite(x + y + z)).toBe(true);
        if (e.kind === 'enemy' && e.alive && e.type !== 'warden') {
          expect(x > minX - 1 && x < maxX + 1 && z > -1 && z < maxZ + 1 && y > -2, `${e.type} at ${x},${y},${z}`).toBe(true);
          expect(z, `${e.type} left behind`).toBeGreaterThan(run.segment.startZ - 6);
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

import { expect } from 'vitest';
import type { TreeId } from '../src/data';
import { createBot } from './bot';
import { createGame, seedRandom } from './harness';

const DT = 1 / 60;

/** All four districts with one tree. The player heals all the while: this is about whether it can be done, not how often it is. */
export async function wholeRun(tree: TreeId): Promise<void> {
  seedRandom(1);
  const t = await createGame({ seed: 1, populate: true });
  t.game.setTree(tree);
  const bot = createBot(t);
  for (let i = 0; i < 14 * 60 * 60 && !t.game.run?.outcome; i++) {
    bot(DT);
    t.game.player.heal(0.2);
    t.game.frame(DT);
  }
  expect(t.game.run?.outcome).toBe('escaped');
  expect(t.game.tier).toBe(4);
}

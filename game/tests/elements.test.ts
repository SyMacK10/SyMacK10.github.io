import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import { WARDEN } from '../src/data';
import { Warden } from '../src/entities/Warden';
import { aimAt, createGame, seedRandom } from './harness';

beforeEach(() => seedRandom(4));

async function lab(tier = 4) {
  const t = await createGame();
  const { game, device, run } = t;
  game.setTree('elements');
  game.setTier(tier);
  game.player.reset(new Vector3(0, 1, 0));
  run(0.5);
  const at = (x: number, z: number, type = 'agent') => game.director.spawn(type, new Vector3(x, 0, z));
  const lay = (kind: 'fire' | 'water' | 'storm', x: number, z: number, radius = 3) => game.ground.add(kind, new Vector3(x, 0.5, z), radius, 10);
  const press = (action: 'grab' | 'ability2' | 'ability4' | 'jump' | 'turn', seconds = 1 / 30) => {
    // One and the same button.
    const all = action === 'jump' ? (['jump', 'ability3'] as const) : [action];
    for (const a of all) device.held.add(a);
    run(seconds);
    for (const a of all) device.held.delete(a);
    run(1 / 60);
  };
  return { ...t, at, lay, press, kinds: () => game.ground.patches.map((p) => p.kind) };
}

describe('bolts', () => {
  it('hit, burn, and leave fire on the ground', async () => {
    const { game, run, at, press, kinds } = await lab(1);
    const agent = at(0, 9);
    run(0.1);
    aimAt(game, agent.center);
    press('grab');
    run(0.4);
    expect(agent.health).toBeLessThan(agent.maxHealth);
    expect(game.ground.burning(agent)).toBe(true);
    expect(kinds()).toEqual(['fire']);
  });

  it('break locks', async () => {
    const { game, press } = await lab(1);
    const lock = game.spawnProp('lock', new Vector3(0, 2, 12));
    aimAt(game, lock.center);
    press('grab', 4);
    expect(lock.disposed).toBe(true);
  });

  it('come in one element at first, and in three at the top', async () => {
    const { game, press } = await lab(1);
    press('turn');
    expect(game.attunement.now).toBe('fire');
    game.setTier(3);
    press('turn');
    expect(game.attunement.now).toBe('water');
    press('turn');
    expect(game.attunement.now).toBe('fire');
    game.setTier(4);
    press('turn');
    press('turn');
    expect(game.attunement.now).toBe('storm');
  });
});

describe('what the elements make of each other', () => {
  it('fire and water: steam that nobody sees into', async () => {
    const { run, at, lay, kinds } = await lab();
    const agent = at(0, 14) as unknown as { seesPlayer: boolean };
    run(1.8);
    expect(agent.seesPlayer).toBe(true);
    lay('fire', 0, 0);
    lay('water', 0, 0);
    expect(kinds()).toEqual(['steam']);
    run(0.8);
    expect(agent.seesPlayer).toBe(false);
  });

  it('water and storm: a shock that runs from one to the next, and not to those who are dry', async () => {
    const { run, at, lay } = await lab();
    const wet = [at(-2, 10), at(1, 11), at(2, 9)];
    const dry = at(14, 10);
    lay('water', 0, 10, 5);
    run(0.6);
    const before = wet.map((e) => e.health);
    lay('storm', 0, 10);
    run(0.02);
    wet.forEach((e, i) => expect(e.health).toBeLessThan(before[i]));
    expect(dry.health).toBe(dry.maxHealth);
  });

  it('fire and storm: fire that goes looking for someone', async () => {
    const { game, run, at, lay, kinds } = await lab();
    at(8, 12);
    lay('fire', -4, 12);
    lay('storm', -4, 12);
    expect(kinds()).toEqual(['firestorm']);
    const [storm] = game.ground.patches;
    const { x } = storm.at;
    run(1.5);
    expect(storm.at.x).toBeGreaterThan(x + 2);
  });

  it('is over after a while', async () => {
    const { run, lay, kinds } = await lab();
    lay('fire', 0, 8);
    lay('water', 8, 8);
    run(13);
    expect(kinds()).toEqual([]);
  });
});

describe('the rest of the tree', () => {
  it('casts where the reticle is, and again after a moment', async () => {
    const { game, run, at, press, kinds } = await lab(2);
    const agent = at(0, 10);
    run(0.1);
    aimAt(game, agent.position.add(new Vector3(0, -0.8, 0)));
    press('ability2');
    run(0.2);
    expect(agent.health).toBeLessThan(60);
    expect(kinds()).toEqual(['fire']);
    expect(game.abilities.get(1)?.ready).toBeLessThan(1);
    run(4);
    expect(game.abilities.get(1)?.ready).toBe(1);
  });

  it('surges up, once for each time on the ground', async () => {
    const { game, run, at, press, kinds } = await lab(3);
    at(1, 1);
    press('jump');
    run(0.15);
    press('jump');
    run(0.4);
    const top = game.player.position.y;
    expect(top).toBeGreaterThan(4);
    expect(kinds()).toEqual(['fire']);
    press('jump');
    run(0.3);
    expect(game.player.position.y).toBeLessThan(top);
  });

  it('ends in a cataclysm that clears the block', async () => {
    const { game, run, at, press } = await lab();
    const all = [-8, -4, 0, 4, 8].map((x) => at(x, 12));
    run(0.1);
    press('ability4');
    expect(game.cataclysm.active).toBe(true);
    run(7, () => game.player.heal(Infinity));
    expect(game.cataclysm.active).toBe(false);
    expect(all.filter((e) => e.alive).length).toBeLessThanOrEqual(1);
  });

  it('floods the Warden and strikes it down with storm, three times over', async () => {
    const { game, run } = await lab();
    const warden = game.entities.add(new Warden(game.physics, game.views, WARDEN, new Vector3(0, 0, 9), true));
    const both = (seconds: number) =>
      run(seconds, () => {
        warden.think(1 / 60, game.director);
        game.player.heal(Infinity);
      });
    both(2);
    game.destroy(warden);
    both(1);
    for (let i = 0; i < 3; i++) {
      expect(warden.fallen).toBe(false);
      game.ground.afflict(warden, 'storm');
      expect(warden.pulled).toBe(i);
      game.ground.afflict(warden, 'water');
      game.ground.afflict(warden, 'storm');
      both(0.2);
    }
    expect(warden.fallen).toBe(true);
  });

  it('does not hurt its owner', async () => {
    const { game, run, lay } = await lab();
    for (const kind of ['fire', 'storm'] as const) lay(kind, 0, 0);
    run(3);
    expect(game.player.health).toBe(game.player.maxHealth);
  });
});

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../src/city/places';
import { MODIFIERS, TOP_TIER, TREE_IDS, TREES, type TreeId } from '../src/data';
import { Profile } from '../src/run/Profile';
import { createGame, seedRandom } from './harness';
import { visit } from './place';

const DT = 1 / 60;
const NEW: TreeId[] = ['time', 'elements'];

beforeEach(() => seedRandom(1));

function memory(): Storage {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } as unknown as Storage;
}

describe('the choice between the trees', () => {
  it('comes before the first step of the day, and is remembered for the next', async () => {
    const storage = memory();
    const { game, device, run, day } = await visit('downtown', new Profile(storage), true);
    expect(day().phase).toBe('tree');
    const { time } = day();
    run(1);
    expect(day().time).toBe(time);
    device.held.add('choose2');
    run(0.1);
    device.held.clear();
    run(0.1);
    expect(day().phase).toBe('play');
    expect(game.tree).toBe('time');
    expect(game.abilities.get(0)).toBe(game.strike);
    expect(new Profile(storage).tree).toBe('time');
  });

  it('is not asked again on the way through the city', async () => {
    const { game, run, day, confirm } = await visit('downtown', new Profile(), true);
    confirm('tree');
    game.setTree('elements');
    game.moveOn('underground');
    run(0.2);
    expect(day().where.id).toBe('underground');
    expect(day().phase).not.toBe('tree');
    expect(game.tree).toBe('elements');
  });

  it('comes at the start of a run through the districts too', async () => {
    const { game, device, run } = await createGame({ seed: 1, choice: true });
    expect(game.run?.phase).toBe('tree');
    run(1);
    device.held.add('choose3');
    run(0.1);
    device.held.clear();
    run(0.1);
    expect(game.run?.phase).toBe('play');
    expect(game.tree).toBe('elements');
  });

  it('falls back on gravity when what was saved makes no sense', () => {
    const storage = memory();
    const profile = new Profile(storage);
    profile.tree = 'elements';
    const key = 'grab-and-launch.profile';
    const raw = storage.getItem(key);
    expect(raw).toContain('elements');
    storage.setItem(key, (raw as string).replace('"elements"', '"anvils"'));
    expect(new Profile(storage).tree).toBe('gravity');
  });
});

describe.each(TREE_IDS)('%s', (tree) => {
  it('has four powers, one with each tier, and its own cards', async () => {
    const { game } = await createGame();
    game.setTree(tree);
    expect(TREES[tree].tiers).toHaveLength(TOP_TIER);
    for (let tier = 1; tier <= TOP_TIER; tier++) {
      game.setTier(tier);
      expect([0, 1, 2, 3].filter((i) => game.abilities.get(i))).toHaveLength(tier);
    }
    expect(MODIFIERS.filter((m) => m.tree === tree).length).toBeGreaterThanOrEqual(8);
  });

  it('is offered no cards of the others', async () => {
    const { game, day, run } = await visit('downtown');
    game.setTree(tree);
    for (let i = 0; i < 12; i++) {
      (day() as unknown as { offer(): void }).offer();
      for (const m of day().menu.options) expect(['shared', tree]).toContain(m.tree);
    }
    run(0.1);
  });
});

describe.each(NEW)('with %s', (tree) => {
  it.each(Object.keys(PLACES))('no dead end in %s lets anyone out', async (id) => {
    const { game, day, device, run } = await visit(id);
    game.setTree(tree);
    for (const { way } of day().exits.filter((e) => e.way.pays)) {
      const [x, , z] = way.locks[0];
      const [type, gx, gz] = way.guards[0];
      expect(type).toBeTruthy();
      game.player.reset(new Vector3(gx, 1, gz));
      for (let i = 0; i < 5 * 60; i++) {
        for (const e of [...game.director.list]) game.director.remove(e);
        const d = new Vector3(x - game.player.position.x, 0, z - game.player.position.z);
        game.camera.yaw = Math.atan2(d.x, d.z);
        game.camera.pitch = 0.3;
        device.move.y = 1;
        // Everything there is, again and again.
        device.held.clear();
        if (i % 30 < 15) for (const a of ['jump', 'ability3', 'grab'] as const) device.held.add(a);
        if (i % 60 === 40) device.held.add('ability2');
        if (i % 120 === 80) device.held.add('ability4');
        run(DT);
      }
      const { minX, maxX, minZ, maxZ } = game.level.def.bounds;
      const p = game.player.position;
      expect(p.x > minX - 1 && p.x < maxX + 1 && p.z > minZ - 1 && p.z < maxZ + 1, `${way.id}: ${p}`).toBe(true);
      expect(day().outcome).toBeNull();
    }
  });
});

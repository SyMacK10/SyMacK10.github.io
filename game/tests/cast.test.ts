import { describe, expect, it } from 'vitest';
import { BUILD_RANGE, Cast, HEIGHT_RANGE, type LookChange } from '../src/assets/Cast';
import packManifest from '../src/assets/pack.json';
import { ENEMIES, LOOKS } from '../src/data';
import { repaint } from '../src/render/repaint';
import { castPack, createGame, pack } from './harness';

/** Average distance from the middle, front to back. */
const depth = (positions: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 2; i < positions.length; i += 3) sum += Math.abs(positions[i]);
  return sum / (positions.length / 3);
};

const LOOK = { hero: { mesh: 'hero', skin: 'hero' }, agent: { mesh: 'agent', skin: 'agent' } };

describe('a change of look', () => {
  it('thickens one character without touching the others', () => {
    const cast = new Cast(pack, LOOK);
    const [hero, agent] = [cast.geometry('hero').positions!, cast.geometry('agent').positions!];
    cast.change('hero', { build: 1.2 });
    const wider = cast.geometry('hero').positions!;
    expect(wider.length).toBe(hero.length);
    expect(depth(wider)).toBeGreaterThan(depth(hero) * 1.05);
    expect(cast.geometry('agent').positions).toBe(agent);
    cast.change('hero', { build: 1 });
    expect(Array.from(cast.geometry('hero').positions!)).toEqual(Array.from(hero));
  });

  it('keeps build and height within limits', () => {
    const cast = new Cast(pack, LOOK);
    cast.change('hero', { build: 9, height: 0 });
    expect(cast.look('hero')).toMatchObject({ build: BUILD_RANGE[1], height: HEIGHT_RANGE[0] });
  });

  it('never changes the hitbox', async () => {
    /** Where walking into the wall ends. */
    const walk = async (change: LookChange) => {
      const { game, device, run } = await createGame({ cast: new Cast(pack, LOOK) });
      game.views.cast.change('hero', change);
      device.move.y = 1;
      run(6);
      return game.player.position.asArray();
    };
    expect(await walk({ build: 1.25, height: 1.07 })).toEqual(await walk({}));
  });
});

describe('repaint', () => {
  const picture = {
    width: 3,
    height: 1,
    color: new Uint8ClampedArray([200, 100, 50, 255, 100, 50, 25, 255, 200, 100, 50, 255]),
    zones: new Uint8ClampedArray([1, 0, 0, 255, 1, 0, 0, 255, 0, 0, 0, 255]),
  };
  const averages = { fixed: [200, 100, 50], top: [200, 100, 50] };

  it('changes only the zone asked for and keeps its shading', () => {
    const out = repaint(picture, averages, { top: '#0000c8' });
    expect(Array.from(out.slice(0, 3))).toEqual([0, 0, 200]);
    expect(Array.from(out.slice(4, 7))).toEqual([0, 0, 100]);
    expect(Array.from(out.slice(8, 11))).toEqual([200, 100, 50]);
  });

  it('leaves everything alone without colours', () => {
    expect(Array.from(repaint(picture, averages, {}))).toEqual(Array.from(picture.color));
  });
});

describe.skipIf(!castPack)('the fetched people', () => {
  it('have every body, zone and animation the game asks for', () => {
    const people = castPack!;
    const rigged = Object.values(ENEMIES).filter((e) => e.model !== 'drone' && e.model !== 'warden_body');
    for (const model of ['hero', ...rigged.map((e) => e.model)]) expect(LOOKS[model], model).toBeDefined();
    for (const [model, look] of Object.entries(LOOKS)) {
      for (const other of look.others ?? []) expect(LOOKS[other], other).toBeDefined();
      const parts = look.head ? [`head-${look.head}`, `outfit-${look.outfit}`] : [look.mesh ?? ''];
      for (const part of parts) expect(people.vertexData(part).matricesWeights, part).toBeTruthy();
      const skins = look.head ? parts : [look.skin ?? ''];
      for (const zone of Object.keys(look.colors ?? {})) {
        expect(skins.some((skin) => zone in people.zones[skin]), `${model} ${zone}`).toBe(true);
      }
    }
    // Nothing plays the old pack's cheer.
    for (const clip of Object.keys(packManifest.clips).filter((c) => c !== 'cheer')) expect(people.hasClip(clip), clip).toBe(true);
  });
});

describe.skipIf(!castPack)('people in the street', () => {
  it.each(['layla', 'daniel', 'earl', 'boleslaw', 'dario', 'valeria'])('%s keeps their head when far away', (name) => {
    const cast = new Cast(castPack!, LOOKS);
    const head = (model: string) => {
      const { positions, indices } = cast.geometry(model);
      const at = (i: number) => positions![indices![i] * 3 + 1];
      let [count, top] = [0, 0];
      for (let i = 0; i < indices!.length; i += 3) {
        if ((at(i) + at(i + 1) + at(i + 2)) / 3 < 1.55) continue;
        count++;
        top = Math.max(top, at(i), at(i + 1), at(i + 2));
      }
      return { count, top };
    };
    const far = head(`far-walker-${name}`);
    expect(far.count).toBeGreaterThan(40);
    expect(far.top).toBeCloseTo(head(`walker-${name}`).top, 1);
  });
});

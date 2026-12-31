import { existsSync } from 'node:fs';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { Settings } from '../src/core/settings';
import { CREATOR, HINTS, PROPS, SOUNDS, STORY } from '../src/data';
import { KEY_NAMES } from '../src/input/bindings';
import { AutoQuality } from '../src/render/quality';
import { hintText } from '../src/run/Coach';
import { Profile } from '../src/run/Profile';
import { aimAt, castPack, createGame, type HarnessOptions } from './harness';

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear = () => this.items.clear();
  getItem = (k: string) => this.items.get(k) ?? null;
  key = (i: number) => [...this.items.keys()][i] ?? null;
  removeItem = (k: string) => void this.items.delete(k);
  setItem = (k: string, v: string) => void this.items.set(k, v);
}

const day = (options: HarnessOptions = {}) => createGame({ seed: 5, guided: true, profile: new Profile(), ...options });

describe('settings', () => {
  it('last between visits, and survive nonsense', () => {
    const store = new MemoryStorage();
    const first = new Settings(store);
    first.set('fov', 200);
    first.set('quality', 'low');
    first.set('invertY', true);
    const again = new Settings(store);
    expect([again.get('fov'), again.get('quality'), again.get('invertY')]).toEqual([80, 'low', true]);
    store.setItem('grab-and-launch.settings', '{"fov":"wide","quality":"ultra","master":0.2}');
    const damaged = new Settings(store);
    expect([damaged.get('fov'), damaged.get('quality'), damaged.get('master')]).toEqual([57, 'auto', 0.2]);
    store.setItem('grab-and-launch.settings', 'null');
    expect(new Settings(store).get('fov')).toBe(57);
  });
});

describe('automatic quality', () => {
  const feed = (q: AutoQuality, ms: () => number) => {
    for (let i = 0; i < 1200; i++) q.frame(ms());
    return q.level;
  };
  it('leaves a fast computer alone', () => {
    expect(feed(new AutoQuality(), () => 16.7)).toBe('high');
    let i = 0;
    expect(feed(new AutoQuality(), () => (i++ % 20 === 0 ? 70 : 12))).toBe('high');
  });
  it('steps down while that helps', () => {
    const q = new AutoQuality();
    expect(feed(q, () => ({ high: 40, medium: 28, low: 19 })[q.level])).toBe('low');
  });
  it('gives the picture back when it does not', () => {
    expect(feed(new AutoQuality(), () => 33.3)).toBe('high');
  });
});

describe('the first morning', () => {
  it('is a slow walk, then a faint, then the first scene; and only once', async () => {
    const { game, device, run } = await day();
    expect(game.run?.phase).toBe('prologue');
    expect(game.director.aliveCount).toBe(0);
    const from = game.player.position.z;
    device.move.y = 1;
    device.held.add('dodge');
    run(2);
    expect(game.player.dodging).toBe(false);
    expect((game.player.position.z - from) / 2).toBeLessThan(3);
    expect(game.run?.prologue?.caption.text).toBe(STORY.prologue[0]);
    run(12);
    expect(game.run?.phase).toBe('wake');
    expect(game.director.aliveCount).toBeGreaterThan(0);
    device.held.clear();
    game.reset();
    expect(game.run?.phase).toBe('wake');
  });

  it('does not wait for ever for someone who stands still', async () => {
    const { game, run } = await day();
    run(34);
    expect(game.run?.phase).toBe('wake');
  });

  it('is not there without a guide', async () => {
    const { game } = await day({ guided: false });
    expect(game.run?.phase).toBe('wake');
    expect(game.coach).toBeNull();
  });
});

describe('hints', () => {
  it('teach a grab and a throw, point at something to grab, and do not come back', async () => {
    const profile = new Profile();
    profile.learn('prologue');
    const { game, device, run } = await day({ profile });
    run(0.6);
    device.held.add('confirm');
    run(0.1);
    device.held.clear();
    expect(game.run?.phase).toBe('play');
    run(1);
    expect(game.coach?.hint).toBe('grab');
    const { point } = game.coach!;
    expect(point).not.toBeNull();
    expect(Vector3.Distance(point!, game.player.position)).toBeLessThan(game.tuning.get('grabRange'));
    aimAt(game, point!);
    device.held.add('grab');
    run(1);
    expect(game.grab.held).not.toBeNull();
    run(1);
    expect(game.coach?.hint).toBe('throw');
    device.held.clear();
    run(1);
    expect(profile.knows('hint:grab') && profile.knows('hint:throw')).toBe(true);
    expect(['grab', 'throw']).not.toContain(game.coach?.hint);
  });

  it('name every control they mention, on both devices', () => {
    for (const id of Object.keys(HINTS) as (keyof typeof HINTS)[]) {
      for (const [, action] of HINTS[id].matchAll(/\{(\w+)\}/g)) {
        for (const names of Object.values(KEY_NAMES)) expect(names[action], `${id}: ${action}`).toBeTruthy();
      }
      expect(hintText(id, KEY_NAMES.gamepad)).toMatch(/^[A-Z]/);
    }
  });
});

describe('locking on', () => {
  const fight = async () => {
    const t = await createGame();
    const { game } = t;
    const a = game.director.spawn('agent', new Vector3(0, 0, -4));
    const b = game.director.spawn('agent', new Vector3(6, 0, -4));
    game.player.hurt = () => undefined;
    t.run(0.3);
    aimAt(game, a.center);
    return { ...t, a, b, press: () => {
      t.device.held.add('lock');
      t.run(0.05);
      t.device.held.delete('lock');
      t.run(0.05);
    } };
  };

  it('keeps the view on a moving enemy until it is let go', async () => {
    const { game, a, press, device, run } = await fight();
    press();
    expect(game.lockOn.target).toBe(a);
    device.move.x = 1;
    run(1);
    const to = a.center.subtract(game.camera.position).normalize();
    expect(Vector3.Dot(to, game.camera.forward)).toBeGreaterThan(0.99);
    press();
    expect(game.lockOn.target).toBeNull();
  });

  it('goes to the next one on a flick, and when the first is beaten', async () => {
    const { game, a, b, press, device, run } = await fight();
    press();
    run(0.5);
    device.look.x = 0.09;
    run(0.06);
    device.look.x = 0;
    run(0.1);
    expect(game.lockOn.target).toBe(b);
    game.destroy(b);
    run(0.1);
    expect(game.lockOn.target).toBe(a);
  });

  it('finds something to throw by itself when the target cannot be lifted', async () => {
    const { game, a, press, run } = await fight();
    press();
    game.grab.maxLift = 40;
    game.spawnProp('crate', game.player.position.add(new Vector3(1.5, 0.3, 3)));
    run(0.5);
    expect(game.lockOn.target).toBe(a);
    expect(game.grab.target?.type).toBe('crate');
  });
});

describe('supplies', () => {
  it('fall in when there is nothing left to throw, so that no fight can become impossible', async () => {
    const { game, run } = await createGame({ seed: 5, district: 3 });
    game.player.hurt = () => undefined;
    const loose = () => [...game.entities.all].filter((e) => e.kind === 'prop' && game.grab.canLift(e));
    for (const e of loose()) game.entities.remove(e);
    expect(loose()).toHaveLength(0);
    run(4);
    expect(loose().length).toBeGreaterThan(2);
  });

  it('do not get in the way of the finisher', async () => {
    const { game, run } = await createGame({ seed: 5, district: 3 });
    game.player.hurt = () => undefined;
    const warden = game.run!.callWarden(game.player.position.add(new Vector3(0, -0.95, 12)));
    // The one at the end, not the one that hunts.
    game.run!.boss = warden;
    run(3);
    warden.damage(Infinity);
    run(1);
    expect(warden.broken).toBe(true);
    const between = Vector3.Lerp(game.player.position, warden.position, 0.5);
    game.spawnProp('crate', new Vector3(between.x, 1, between.z));
    aimAt(game, new Vector3(between.x, 1.6, between.z));
    run(0.1);
    expect(game.grab.target?.type).toBe('warden');
  });
});

describe('giving up', () => {
  it('ends the day and keeps the fragments', async () => {
    const profile = new Profile();
    const { game } = await createGame({ seed: 5, profile });
    game.run!.fragments = 7;
    game.run!.giveUp();
    expect(game.run!.phase).toBe('over');
    expect([profile.fragments, profile.captures]).toEqual([7, 1]);
    game.run!.giveUp();
    expect(profile.fragments).toBe(7);
  });
});

describe('sounds', () => {
  it('have their files, and every prop has one', () => {
    for (const [name, { files }] of Object.entries(SOUNDS)) {
      for (const file of files) expect(existsSync(new URL(`../src/audio/files/${file}.mp3`, import.meta.url)), `${name}: ${file}`).toBe(true);
    }
    for (const [type, { sound }] of Object.entries(PROPS)) if (sound) expect(SOUNDS, type).toHaveProperty(sound);
  });

  it('are announced: shots, marks on the ground, and pain', async () => {
    const { game, run } = await createGame();
    const heard: string[] = [];
    for (const e of ['shot', 'warning', 'hurt'] as const) game.events.on(e, () => heard.push(e));
    game.projectiles.fire(new Vector3(0, 5, 0), new Vector3(1, 0, 0), 1);
    game.telegraphs.add(new Vector3(0, 0, 0), 1, 1, () => undefined);
    game.player.hurt(5);
    run(0.1);
    expect(heard).toEqual(['shot', 'warning', 'hurt']);
  });
});

describe.skipIf(!castPack)('the character creator', () => {
  it('has a name for every head and outfit, and none for what is not there', () => {
    expect(castPack!.named('head-').sort()).toEqual(Object.keys(CREATOR.heads).sort());
    expect(castPack!.named('outfit-').sort()).toEqual(Object.keys(CREATOR.outfits).sort());
  });
});

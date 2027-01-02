import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { ENEMIES, LAB, MODIFIERS, STORY } from '../src/data';
import type { Commander } from '../src/entities/Commander';
import type { Controller } from '../src/entities/Controller';
import type { Enemy } from '../src/entities/Enemy';
import type { Entity } from '../src/entities/Entity';
import type { Warden } from '../src/entities/Warden';
import { Profile } from '../src/run/Profile';
import { aimAt, createGame, type TestGame } from './harness';

const at = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** A bare room and a player who cannot be hurt, unless a test wants that. */
async function room(tier: number, safe = true) {
  const t = await createGame({ room: { posts: [], props: [], boxes: [], ramps: [] } });
  if (safe) t.game.player.hurt = () => {};
  t.game.setTier(tier);
  t.game.player.teleport(at(0, 0.95, -20));
  t.run(0.1);
  return t;
}

function pacify(e: Enemy): Enemy {
  (e as unknown as { fight: () => void }).fight = () => {};
  return e;
}

function hurl(e: Entity, target: Vector3, speed = 26): void {
  e.onGrabbed();
  e.onReleased();
  e.launch(target.subtract(e.position).normalize().scaleInPlace(speed), Vector3.Zero(), 0);
}

function press({ device, run }: TestGame, action: Parameters<TestGame['device']['held']['add']>[0], seconds = 0.05, each?: () => void) {
  device.held.add(action);
  run(seconds, each);
  device.held.delete(action);
  run(0.05);
}

/** Memory that behaves like the browser's. */
function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as unknown as Storage;
}

describe('power tiers', () => {
  it('each adds one ability and never takes one away', async () => {
    const { game } = await room(1);
    const { grab, burst, hover, singularity, abilities } = game;
    const slots = () => [0, 1, 2, 3].map((i) => abilities.get(i));
    expect(slots()).toEqual([grab, null, null, null]);
    game.setTier(2);
    expect(slots()).toEqual([grab, burst, null, null]);
    game.setTier(4);
    expect(slots()).toEqual([grab, burst, hover, singularity]);
  });

  it('burst: a tap knocks over who is in front and leaves alone who is behind', async () => {
    const t = await room(2);
    const front = pacify(t.game.director.spawn('agent', at(0, 0, -16)));
    const back = pacify(t.game.director.spawn('agent', at(0, 0, -23)));
    t.game.camera.yaw = t.game.camera.pitch = 0;
    t.run(0.2);
    press(t, 'ability2');
    expect(front.state).toBe('tumble');
    expect(front.velocity().z).toBeGreaterThan(4);
    expect(back.state).toBe('stand');
  });

  it('burst: held, it digs up debris that stops shots, then goes off as a ring', async () => {
    const t = await room(2);
    const { game } = t;
    const near = pacify(game.director.spawn('agent', at(3.5, 0, -20)));
    t.run(0.2);
    t.device.held.add('ability2');
    t.run(2);
    expect(game.burst.debris.length).toBeGreaterThanOrEqual(4);
    for (const e of game.burst.debris) expect(Vector3.Distance(e.position, game.player.position)).toBeLessThan(3);
    let hits = 0;
    game.player.hurt = () => void hits++;
    game.projectiles.fire(at(0, 1, -8), at(0, 0, -25), 10);
    t.run(0.8);
    expect(hits).toBe(0);
    game.player.hurt = () => {};
    t.device.held.clear();
    t.run(0.3);
    expect(game.burst.debris).toHaveLength(0);
    expect(near.health).toBeLessThan(near.maxHealth);
  });

  it('hover: holding jump keeps the player up, until it runs out', async () => {
    const t = await room(3);
    const { player } = t.game;
    const floor = player.position.y;
    t.device.held.add('jump').add('ability3');
    t.run(1.8);
    expect(player.position.y).toBeGreaterThan(floor + 1.8);
    t.run(3);
    expect(player.position.y).toBeLessThan(floor + 0.1);
  });

  it('tier 3 lifts three bodies at once, and a car', async () => {
    const t = await room(3);
    const { game } = t;
    const crates = [-1.2, 0, 1.2].map((x) => game.spawnProp('crate', at(x, 0.5, -14)));
    t.run(0.3, () => aimAt(game, crates[1].position));
    t.device.held.add('grab');
    t.run(0.6);
    expect(game.grab.others).toHaveLength(2);
    t.device.held.clear();
    t.run(0.1);
    for (const c of crates) expect(c.velocity().length()).toBeGreaterThan(9);

    for (const c of crates) game.entities.remove(c);
    const car = game.spawnProp('car', at(0, 1, -12));
    t.run(0.4, () => aimAt(game, car.position));
    t.device.held.add('grab');
    t.run(1.2, () => aimAt(game, at(0, 4, -8)));
    expect(game.grab.held === car).toBe(true);
    expect(car.position.y).toBeGreaterThan(1.3);
    game.setTier(2);
    expect(game.grab.canLift(car)).toBe(false);
  });

  it('singularity: flies, gathers what is near the reticle, throws all of it, then has to recover', async () => {
    const t = await room(4);
    const { game } = t;
    const crates = Array.from({ length: 6 }, (_, i) => game.spawnProp('crate', at((i - 2.5) * 1.5, 0.5, -10)));
    const agent = pacify(game.director.spawn('agent', at(0, 0, -8)));
    t.run(0.2, () => aimAt(game, at(0, 1.5, -9)));
    press(t, 'ability4');
    expect(game.player.flying).toBe(true);
    t.run(1.5);
    expect(game.singularity.caught.length).toBeGreaterThan(5);
    expect(agent.held).toBe(true);
    press(t, 'ability4');
    expect(game.player.flying).toBe(false);
    expect(crates.filter((c) => c.velocity().length() > 8).length).toBeGreaterThan(3);
    expect(game.singularity.ready).toBeLessThan(0.1);
    press(t, 'ability4');
    expect(game.singularity.active).toBe(false);
  });
});

describe('newer enemies', () => {
  it('the marksman warns, then hits hard; cover takes the shot instead', async () => {
    const shots = async (cover: boolean) => {
      const t = await room(1);
      let hurt = 0;
      t.game.player.hurt = (n) => void (hurt += n);
      t.game.director.spawn('marksman', at(0, 0, 14));
      if (cover) t.game.spawnProp('dumpster', at(0, 0.9, -16));
      t.run(1);
      expect(hurt).toBe(0);
      t.run(9);
      return hurt;
    };
    // At least one shot, however long it waited before the first.
    expect(await shots(false)).toBeGreaterThanOrEqual(ENEMIES.marksman.shotDamage ?? Infinity);
    expect(await shots(true)).toBe(0);
  });

  it('the suppressor takes the powers away inside its field and drops what is held', async () => {
    const t = await room(3);
    const { game } = t;
    const crate = game.spawnProp('crate', at(0, 0.5, -16));
    t.run(0.3, () => aimAt(game, crate.position));
    t.device.held.add('grab');
    t.run(0.3);
    expect(game.grab.held === crate).toBe(true);
    const s = pacify(game.director.spawn('suppressor', at(3, 0, -20)));
    t.run(0.8);
    expect(game.suppressed).toBe(true);
    expect(game.grab.held).toBeNull();
    expect(game.grab.canLift(s)).toBe(false);
    hurl(game.spawnProp('crate', at(9, 1.2, -20)), s.center);
    t.run(0.6);
    expect(s.state).toBe('tumble');
    expect(game.suppressed).toBe(false);
    game.destroy(s);
    t.run(5);
    expect(game.suppressed).toBe(false);
  });
});

describe('bosses', () => {
  const arena = async (district: number) => {
    // Otherwise the Warden's first visit, blocks earlier, would still be going on: this gets here in no time.
    const profile = new Profile();
    profile.learn('warden');
    const t = await createGame({ seed: 3, district, profile });
    const { game, run } = t;
    game.player.hurt = () => {};
    const current = game.run!;
    while (!current.segment.boss) {
      current.breakLocks();
      game.player.teleport(at(0, 0.95, current.gate!.z + 2));
      run(0.05);
      for (let i = 0; i < 60 && current.phase === 'pick'; i++) {
        t.device.held.add('confirm');
        run(0.05);
        t.device.held.clear();
        run(0.05);
      }
    }
    run(0.2);
    return { ...t, current };
  };

  it('the Controller hangs on its drones: with them gone it falls and can be hurt', async () => {
    const { game, run, current } = await arena(1);
    const boss = current.boss as Controller;
    run(4);
    expect(boss.links.length).toBeGreaterThan(1);
    expect(boss.position.y).toBeGreaterThan(3);
    boss.damage(200);
    const shielded = boss.maxHealth - boss.health;
    expect(shielded).toBeLessThan(20);
    for (const d of [...boss.links]) game.destroy(d);
    run(1.2);
    expect(boss.open).toBe(true);
    expect(boss.position.y).toBeLessThan(2.2);
    boss.damage(200);
    expect(boss.maxHealth - boss.health).toBeGreaterThan(shielded + 150);
    run(12);
    expect(boss.links.length).toBeGreaterThan(2);
    game.destroy(boss);
    run(4);
    expect(current.phase).toBe('tier');
    expect(game.tier).toBe(3);
  });

  it('the Commander: cargo dropped on his head overheats the field', async () => {
    const { game, run, current } = await arena(2);
    const boss = current.boss as Commander;
    run(1);
    game.player.teleport(boss.position.add(at(5, 0, 0)));
    run(0.4);
    expect(game.suppressed).toBe(true);
    const { startZ } = current.segment;
    boss.teleport(at(-9, boss.position.y, startZ + 14), Quaternion.Identity());
    pacify(boss);
    run(0.1);
    const cargo = [...game.entities.all].find((e) => e.type === 'cargo' && Vector3.Distance(e.position, boss.position) < 6)!;
    const hook = [...game.entities.all].find((e) => e.type === 'hook' && Vector3.Distance(e.position, cargo.position) < 3)!;
    run(1);
    expect(cargo.position.y).toBeGreaterThan(4);
    const before = boss.health;
    game.destroy(hook);
    run(1.5);
    expect(cargo.position.y).toBeLessThan(4);
    expect(before - boss.health).toBeGreaterThan(60);
    expect(boss.open).toBe(true);
    expect(game.suppressed).toBe(false);
  });

  it('the Warden: broken, pulled loose in three pulls, thrown off the bridge', async () => {
    const t = await arena(3);
    const { game, device, run, current } = t;
    const boss = current.boss as Warden;
    expect(current.warden === boss).toBe(true);
    run(4);
    for (const e of [...game.director.list]) game.director.remove(e);
    expect(game.grab.canLift(boss)).toBe(false);
    for (let i = 0; i < 40 && !boss.broken; i++) {
      boss.damage(5000);
      run(0.5);
    }
    expect(boss.broken && boss.alive).toBe(true);
    run(1.5);
    for (let pull = 1; pull <= 3; pull++) {
      game.director.clear();
      game.player.teleport(boss.position.add(at(0, 0, 11)).multiplyByFloats(1, 0, 1).add(at(0, 1, 0)));
      run(0.2, () => aimAt(game, boss.position));
      device.held.add('grab');
      run(3.2, () => aimAt(game, boss.position));
      device.held.clear();
      run(0.2);
      expect(boss.pulled).toBeCloseTo(pull, 0);
    }
    expect(boss.loose).toBe(true);
    game.director.clear();
    run(0.3, () => aimAt(game, boss.position));
    device.held.add('grab');
    run(1.5, () => aimAt(game, at(boss.position.x, 7, boss.position.z)));
    expect(game.grab.held === boss).toBe(true);
    const side = at(60, 4, game.player.position.z);
    run(1, () => aimAt(game, side));
    device.held.clear();
    run(5);
    expect(current.outcome).toBe('escaped');
    run(5);
    expect(current.phase).toBe('over');
  });
});

describe('the clock of the day', () => {
  it('trains keep to the timetable and clear the track, agents included', async () => {
    const { game, run } = await createGame({ seed: 2, district: 1 });
    game.player.hurt = () => {};
    const { trains } = game.run!;
    const [first] = game.run!.layout.def.trains!;
    const agent = pacify(game.director.spawn('agent', at(first.x, 0, 20)));
    run(first.first - 0.5);
    expect(trains!.due(0)).toBeCloseTo(0.5, 1);
    expect(agent.alive).toBe(true);
    run(5);
    expect(agent.alive).toBe(false);
    run(8);
    expect(trains!.due(0)).toBeGreaterThan(3);
  });

  it('a strike comes nearly without warning once, and is seen coming ever after', async () => {
    const profile = new Profile();
    const lead = async () => {
      const t = await createGame({ seed: 2, profile });
      const run = t.game.run!;
      t.game.player.hurt = () => {};
      t.device.held.add('confirm');
      for (let i = 0; i < 60 && run.phase === 'wake'; i++) {
        t.run(0.1);
        t.device.held.clear();
        t.device.held.add('confirm');
        t.run(0.02);
        t.device.held.clear();
        t.run(0.02);
      }
      expect(run.phase).toBe('play');
      t.game.director.clear();
      t.game.telegraphs.clear();
      const { at: when } = run.segment.block.strikes![0];
      let seen = Infinity;
      t.run(when + 1, () => {
        if (t.game.telegraphs.count > 0) seen = Math.min(seen, run.strikes!.time);
        t.game.director.clear();
      });
      return when - seen;
    };
    expect(await lead()).toBeLessThan(0.7);
    expect(await lead()).toBeGreaterThan(3.5);
    profile.earn(1000);
    profile.buy(LAB.find((l) => l.id === 'recall')!);
    expect(await lead()).toBeGreaterThan(6.5);
  });
});

describe('what carries over', () => {
  it('survives a reload, and a damaged save does not', () => {
    const store = memory();
    const a = new Profile(store);
    a.earn(50);
    const health = LAB.find((l) => l.id === 'health')!;
    expect(a.buy(health)).toBe(true);
    expect(a.buy(health)).toBe(false);
    a.learn('x');
    a.sceneSeen();
    const b = new Profile(store);
    expect([b.fragments, b.level('health'), b.knows('x')]).toEqual([50 - health.costs[0], 1, true]);
    expect(b.scene).toEqual(STORY.wakes[1]);
    store.setItem('grab-and-launch.profile', '{"fragments":-4,"levels":{"health":99},"known":7}');
    const c = new Profile(store);
    expect([c.fragments, c.level('health'), c.knows('x')]).toEqual([0, health.costs.length, false]);
    store.setItem('grab-and-launch.profile', 'nonsense');
    expect(new Profile(store).fragments).toBe(0);
  });

  it('goes from waking up to capture, to the lab, to waking up stronger with the next piece of the story', async () => {
    const profile = new Profile();
    profile.earn(100);
    const t = await createGame({ seed: 4, profile });
    const { game, device, run } = t;
    const first = game.run!;
    expect(first.phase).toBe('wake');
    expect(first.wake!.lines).toEqual(STORY.wakes[0]);
    const health = game.player.health;
    run(1.5);
    expect(first.wake!.caption.text).toBe(STORY.wakes[0][0]);
    run(12);
    expect(first.phase).toBe('play');
    first.fragments = 7;
    game.player.hurt(1000);
    run(6);
    expect(first.phase).toBe('over');
    expect(profile.fragments).toBe(107);
    press(t, 'confirm');
    expect(first.phase).toBe('lab');
    run(1);
    const { lab } = first;
    expect(lab.items[lab.highlight].id).toBe('health');
    press(t, 'confirm');
    expect(profile.level('health')).toBe(1);
    expect(first.phase).toBe('lab');
    device.held.clear();
    for (let i = 0; i < lab.items.length + 2; i++) press(t, 'menuDown');
    expect(lab.onStart).toBe(true);
    press(t, 'confirm');
    expect(game.run === first).toBe(false);
    expect(game.run!.phase).toBe('wake');
    expect(game.run!.wake!.lines).toEqual(STORY.wakes[1]);
    expect(game.player.health).toBe(health + 15);
  });

  it('adds bought modifiers to the pool, a fourth card, and rerolls', async () => {
    const offers = async (profile: Profile) => {
      const t = await createGame({ seed: 4, profile });
      const run = t.game.run!;
      t.game.player.hurt = () => {};
      for (let i = 0; i < 40 && run.phase === 'wake'; i++) {
        t.run(0.3);
        press(t, 'confirm');
      }
      run.breakLocks();
      t.game.player.teleport(at(0, 0.95, run.gate!.z + 2));
      t.run(0.05);
      expect(run.phase).toBe('pick');
      return { t, run };
    };
    const plain = await offers(new Profile());
    expect(plain.run.menu.options).toHaveLength(3);
    expect(plain.run.menu.options.every((m) => m.volume === undefined)).toBe(true);
    const rich = new Profile();
    rich.earn(10000);
    for (const item of LAB) while (rich.buy(item));
    const { t, run } = await offers(rich);
    expect(run.menu.options).toHaveLength(4);
    expect(run.menu.rerolls).toBe(3);
    const before = run.menu.options.map((o) => o.id);
    t.run(0.6);
    press(t, 'reroll');
    expect(run.menu.rerolls).toBe(2);
    expect(run.menu.options.some((o) => before.includes(o.id))).toBe(false);
  });
});

describe('modifiers from the lab', () => {
  async function scene(id: string | null, tier = 1) {
    const t = await room(tier);
    if (id) t.game.modifiers.add(id);
    return t;
  }
  const toss = (t: TestGame, e: Entity, target: Vector3) => {
    hurl(e, target);
    t.game.events.emit('throw', { entity: e, others: [], velocity: e.velocity(), target, speed: 26, swing: 0 });
  };

  it('all belong to a volume the lab sells', () => {
    for (const m of MODIFIERS) if (m.volume) expect(LAB.some((l) => l.id === `volume${m.volume}`), m.id).toBe(true);
  });

  it('meteor: only throws from the air go off', async () => {
    const harm = async (airborne: boolean) => {
      const t = await scene('meteor');
      const near = pacify(t.game.director.spawn('agent', at(3, 0, 0)));
      const crate = t.game.spawnProp('crate', at(0, 2, -6));
      if (airborne) {
        t.game.player.teleport(at(0, 6, -20));
        t.run(0.05);
      }
      toss(t, crate, at(0, 0, 0));
      t.run(0.8);
      return near.maxHealth - near.health;
    };
    expect(await harm(false)).toBe(0);
    expect(await harm(true)).toBeGreaterThan(15);
  });

  it('boomerang: the object comes back', async () => {
    const ends = async (id: string | null) => {
      const t = await scene(id);
      const agent = pacify(t.game.director.spawn('agent', at(0, 0, -4)));
      const crate = t.game.spawnProp('heavyCrate', at(0, 1.2, -14));
      t.game.camera.yaw = 0;
      toss(t, crate, agent.center);
      t.run(2.5);
      return Vector3.Distance(crate.position, t.game.player.position);
    };
    expect(await ends('boomerang')).toBeLessThan((await ends(null)) - 4);
  });

  it('shatter: a thrown object that breaks hurts who is near', async () => {
    const harm = async (id: string | null) => {
      const t = await scene(id);
      const near = pacify(t.game.director.spawn('agent', at(2.5, 0, 0)));
      const crate = t.game.spawnProp('crate', at(0, 1, 0));
      crate.launch(at(0, 1, 0), at(0, 0, 0), 0);
      t.game.destroy(crate);
      t.run(0.3);
      return near.maxHealth - near.health;
    };
    expect(await harm(null)).toBe(0);
    expect(await harm('shatter')).toBeGreaterThan(15);
  });

  it('aftershock doubles the ring, spike drives debris into the held body', async () => {
    const t = await scene('aftershock', 2);
    let blasts = 0;
    t.game.events.on('blast', () => blasts++);
    press(t, 'ability2', 0.5);
    t.run(1);
    expect(blasts).toBe(2);

    const s = await scene('spike', 2);
    const agent = pacify(s.game.director.spawn('agent', at(0, 0, -16)));
    s.run(0.2, () => aimAt(s.game, agent.center));
    s.device.held.add('grab');
    s.run(0.4);
    s.device.held.add('ability2');
    s.run(0.6);
    s.device.held.delete('ability2');
    s.run(0.1);
    expect(agent.health).toBeLessThan(agent.maxHealth - 80);
  });

  it('mirror: debris sends shots back', async () => {
    const t = await scene('mirror', 2);
    const agent = pacify(t.game.director.spawn('agent', at(0, 0, -8)));
    t.device.held.add('ability2');
    t.run(0.6);
    t.game.projectiles.fire(at(0, 1, -9), at(0, 0, -25), 10);
    t.run(0.8);
    expect(agent.health).toBeLessThan(agent.maxHealth);
  });

  it('undertow: a tap pulls instead of pushing', async () => {
    const t = await scene('undertow', 2);
    const agent = pacify(t.game.director.spawn('agent', at(0, 0, -12)));
    t.game.camera.yaw = t.game.camera.pitch = 0;
    t.run(0.2);
    press(t, 'ability2');
    expect(agent.velocity().z).toBeLessThan(-4);
  });

  it('tow line: a flying body takes along who it passes', async () => {
    const t = await scene('tow');
    const agent = pacify(t.game.director.spawn('agent', at(1.4, 0, -8)));
    toss(t, t.game.spawnProp('crate', at(0, 1.2, -14)), at(0, 1.5, 0));
    t.run(0.5);
    expect(agent.position.z).toBeGreaterThan(-6);
  });

  it('second wind: one fatal hit is survived, the next is not', async () => {
    const t = await room(1, false);
    t.game.modifiers.add('wind');
    const { player } = t.game;
    player.hurt(1000);
    t.run(1.5);
    expect(player.alive).toBe(true);
    expect(player.health).toBeGreaterThan(20);
    player.hurt(1000);
    expect(player.alive).toBe(false);
  });

  it('updraft: a dodge in the air goes up', async () => {
    const top = async (id: string | null) => {
      const t = await scene(id);
      press(t, 'jump');
      t.run(0.25);
      press(t, 'dodge');
      let y = 0;
      t.run(1, () => (y = Math.max(y, t.game.player.position.y)));
      return y;
    };
    expect(await top('updraft')).toBeGreaterThan((await top(null)) + 0.8);
  });

  it('gate breaker heals, slow blink slows the world', async () => {
    const t = await scene('breaker');
    const { game } = t;
    game.player.health = 40;
    game.events.emit('gate', { point: at(0, 0, 0) });
    expect(game.player.health).toBe(55);
    game.modifiers.add('blink');
    game.projectiles.onDodged?.();
    expect(game.modifiers.pace).toBeLessThan(0.5);
    t.run(1.5);
    expect(game.modifiers.pace).toBe(1);
  });
});

describe('the bridge', () => {
  it('has open sides: a fall costs health and ends well away from the edge', async () => {
    const { game, device, run } = await createGame({ seed: 2, district: 3 });
    const { player } = game;
    game.director.clear();
    const { health } = player;
    game.camera.yaw = Math.PI / 2;
    device.move.y = 1;
    let low = 0;
    for (let i = 0; i < 600 && low > -6; i++) {
      run(1 / 60);
      low = Math.min(low, player.position.y);
      game.director.clear();
    }
    device.move.y = 0;
    run(1.5);
    expect(low).toBeLessThan(-6);
    expect(player.health).toBeLessThan(health);
    expect(player.position.y).toBeGreaterThan(0.5);
    expect(Math.abs(player.position.x)).toBeLessThan(9.5);
  });
});

import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { seeded } from '../src/core/random';
import { DISTRICTS, ENEMIES, MODIFIERS } from '../src/data';
import { Captain } from '../src/entities/Captain';
import type { Enemy } from '../src/entities/Enemy';
import type { Entity } from '../src/entities/Entity';
import { layOutDistrict } from '../src/world/District';
import { FlowField } from '../src/world/FlowField';
import { aimAt, createGame, pack, type TestGame } from './harness';

const DISTRICT_1 = DISTRICTS[0];
const UP = Quaternion.Identity();
const at = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** A bare room, a player who cannot be hurt, and nothing else. */
async function room(posts: { x: number; z: number; bottom: number; top: number }[] = []) {
  const t = await createGame({ room: { posts, props: [], boxes: [], ramps: [] } });
  t.game.player.hurt = () => {};
  t.game.player.teleport(at(0, 0.95, -20));
  t.run(0.1);
  return t;
}

/** Send a body at a point as a throw would. */
function hurl(e: Entity, target: Vector3, speed = 26): void {
  e.onGrabbed();
  e.onReleased();
  e.launch(target.subtract(e.position).normalize().scaleInPlace(speed), Vector3.Zero(), 0);
}

/** Take the enemy out of its own hands: it stands where it is and does nothing. */
function pacify(e: Enemy): void {
  (e as unknown as { fight: () => void }).fight = () => {};
}

async function toBoss(seed = 3) {
  const t = await createGame({ seed });
  const run = t.game.run!;
  t.game.player.hurt = () => {};
  while (!run.segment.boss) await nextBlock(t);
  return { ...t, captain: run.boss as Captain };
}

async function nextBlock({ game, device, run }: TestGame) {
  const current = game.run!;
  const { stage } = current;
  current.breakLocks();
  game.player.teleport(at(0, 0.95, current.gate!.z + 2));
  run(0.05);
  expect(current.stage).toBe(stage + 1);
  run(0.6);
  if (current.phase === 'pick') {
    device.held.add('confirm');
    run(0.05);
    device.held.clear();
    run(0.05);
  }
  expect(current.phase).toBe('play');
}

describe('district layout', () => {
  const lay = (seed: number) => layOutDistrict(DISTRICT_1, pack, seeded(seed));
  const order = (seed: number) => lay(seed).segments.map((s) => s.block.id);

  it('draws three different blocks and ends at the boss, the same way for the same seed', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const ids = order(seed);
      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(4);
      expect(ids[3]).toBe(DISTRICT_1.boss.id);
      expect(order(seed)).toEqual(ids);
      seen.add(ids.join());
    }
    expect(seen.size).toBeGreaterThan(12);
  });

  it('can be walked from start to boss, and every enemy and drop point has floor to stand on', async () => {
    for (const seed of [2, 1, 5]) {
      const { game } = await createGame({ seed });
      const { layout } = game.run!;
      const flow = new FlowField(game.level.solids, game.level.def.bounds, ENEMIES.agent.radius + 0.05, ENEMIES.agent.height);
      flow.compute(at(0, 0, layout.segments[3].startZ + 20));
      expect(flow.direction(game.player.position, new Vector3()), `seed ${seed}`).not.toBeNull();
      for (const s of layout.segments) {
        const bad: string[] = [];
        const spots = [...s.block.enemies.map(([, x, z]) => [x, z]), ...s.block.spawns] as number[][];
        for (const [x, z] of spots) {
          const p = at(x, 0, s.startZ + z);
          if (!flow.isWalkable(p) || !flow.direction(p, new Vector3())) bad.push(`${x},${z}`);
        }
        expect(bad, s.block.id).toEqual([]);
      }
    }
  });
});

describe('a run', () => {
  it('opens a gate when both locks are broken by throws, and only by throws', async () => {
    const { game, run } = await createGame({ seed: 2 });
    game.player.hurt = () => {};
    const gate = game.run!.gate!;
    for (const lock of gate.locks) {
      const crate = game.spawnProp('crate', lock.position.add(at(0, 0, -4)));
      crate.body.setLinearVelocity(at(0, 0, 20)); // Moving, but not thrown.
      run(0.5);
      expect(lock.alive).toBe(true);
      for (let i = 0; i < 6 && lock.alive; i++) {
        hurl(game.spawnProp('crate', lock.position.add(at(0, 0, -4))), lock.position);
        run(0.4);
      }
      expect(lock.alive).toBe(false);
    }
    expect(gate.open).toBe(true);
    run(1.5);
    expect(gate.mesh.position.y).toBeLessThan(-2);
  });

  it('offers three unowned picks, freezes the world meanwhile, and shuts the gate behind', async () => {
    const { game, device, run } = await createGame({ seed: 2 });
    const current = game.run!;
    game.player.hurt = () => {};
    const first = current.gate!;
    const left = [...game.director.list];
    current.breakLocks();
    game.player.teleport(at(0, 0.95, first.z + 2));
    run(0.05);
    expect(current.phase).toBe('pick');
    expect(new Set(current.menu.options.map((o) => o.id)).size).toBe(3);
    expect(left.every((e) => e.disposed)).toBe(true);
    const { time } = current;
    device.held.add('grab').add('confirm'); // Pressed at once: ignored.
    run(0.2);
    device.held.clear();
    run(0.5);
    expect(current.phase).toBe('pick');
    expect(current.time).toBe(time);
    const last = current.menu.options[2];
    device.held.add('choose3');
    run(0.05);
    expect(current.phase).toBe('play');
    expect(game.modifiers.list.map((m) => m.id)).toEqual([last.id]);
    device.held.clear();
    run(1.5);
    expect(first.mesh.position.y).toBeGreaterThan(2);
    // Newcomers stand in the new block, not where recycled bodies last stood.
    for (const e of game.director.list) expect(e.position.z).toBeGreaterThan(first.z);
    current.breakLocks();
    game.player.teleport(at(0, 0.95, current.gate!.z + 2));
    run(0.05);
    expect(current.menu.options.some((o) => o.id === last.id)).toBe(false);
  });

  it('heats up with time and kills, and sends more enemies as it does', async () => {
    const { game, run } = await createGame({ seed: 4 });
    game.player.hurt = () => {};
    const current = game.run!;
    run(2);
    const idle = current.heat.value;
    expect(idle).toBeGreaterThan(0);
    game.destroy([...game.director.list][0]);
    expect(current.heat.value).toBeGreaterThan(idle + 0.3);
    expect(current.kills).toBe(1);
    const { wanted } = current.heat;
    current.heat.add(60);
    expect(current.heat.wanted).toBeGreaterThan(wanted + 3);
    run(20);
    expect(game.director.aliveCount).toBeGreaterThan(wanted + 1);
  });

  it('brings an unkillable Warden at full heat', async () => {
    const { game, run } = await createGame({ seed: 4 });
    let hurt = 0;
    game.player.hurt = (n) => void (hurt += n);
    const current = game.run!;
    current.heat.add(100);
    run(0.1);
    const warden = current.warden!;
    expect(warden.grabbable && game.grab.canLift(warden)).toBe(false);
    game.destroy(warden);
    run(12);
    expect(current.warden === warden && warden.alive).toBe(true);
    expect(hurt).toBeGreaterThan(0);
  });

  it('shows the Warden once on the way in, then it leaves', async () => {
    const t = await createGame({ seed: 4 });
    t.game.player.hurt = () => {};
    await nextBlock(t);
    t.run(0.5);
    expect(t.game.run!.warden).not.toBeNull();
    t.run(10);
    expect(t.game.run!.warden).toBeNull();
  });

  it('brings in the people behind a gate one by one, not all in the same frame', async () => {
    const { game } = await createGame({ seed: 5 });
    const current = game.run!;
    const { list } = game.director;
    current.breakLocks();
    game.player.teleport(at(0, 0.95, current.gate!.z + 2));
    const ahead = () => [...list].filter((e) => e.position.z > current.segment.startZ).length;
    let before = 0;
    let most = 0;
    for (let i = 0; i < 60; i++) {
      game.frame(1 / 60);
      if (current.stage === 0) continue;
      if (current.phase === 'pick') current.phase = 'play';
      most = Math.max(most, ahead() - before);
      before = ahead();
    }
    expect(current.stage).toBe(1);
    expect(before).toBe(DISTRICT_1.waiting[1]);
    expect(most).toBe(1);
  });

  it('ends in capture at zero health, then starts over with a clean slate', async () => {
    const { game, device, run } = await createGame({ seed: 5 });
    const before = game.run!;
    game.modifiers.add('echo');
    game.player.hurt(1000);
    run(0.1);
    expect(before.outcome).toBe('captured');
    run(4.5);
    expect(before.phase).toBe('over');
    device.held.add('confirm');
    run(0.05);
    expect(game.run === before).toBe(false);
    expect(game.run!.phase).toBe('play');
    expect(game.run!.heat.value).toBeLessThan(1);
    expect(game.modifiers.list).toHaveLength(0);
    expect(game.player.health).toBe(game.player.maxHealth);
  });

  it('keeps the player inside the world while the Warden stands on them', async () => {
    const { game, run } = await createGame({ seed: 4 });
    game.player.hurt = () => {};
    game.run!.callWarden(game.player.position.clone().addInPlaceFromFloats(0, -0.95, 0));
    let low = Infinity;
    run(15, () => (low = Math.min(low, game.player.position.y)));
    expect(low).toBeGreaterThan(0.5);
  });
});

describe('enemies', () => {
  it('ragdolls when lifted, and gets up again in the same place', async () => {
    const { game, run } = await room();
    const agent = game.director.spawn('agent', at(0, 0, 0));
    pacify(agent);
    run(0.2);
    agent.tumble();
    run(0.3);
    expect(agent.state).toBe('tumble');
    let where = agent.position.clone();
    run(6, () => {
      if (agent.state === 'tumble') where = agent.position.clone();
    });
    expect(agent.state).toBe('stand');
    expect(Math.hypot(agent.position.x - where.x, agent.position.z - where.z)).toBeLessThan(1.3);
    expect(agent.position.y).toBeCloseTo(ENEMIES.agent.height / 2, 0);
  });

  it('riot shield stops a throw from the front, not from behind', async () => {
    const hit = async (from: number) => {
      const { game, run } = await room();
      const riot = game.director.spawn('riot', at(0, 0, 0));
      run(1.2); // Faces the player, to the south.
      const crate = game.spawnProp('crate', at(riot.position.x, 1, riot.position.z + from));
      hurl(crate, riot.center);
      run(0.35);
      return riot.maxHealth - riot.health;
    };
    expect(await hit(-4)).toBe(0);
    expect(await hit(4)).toBeGreaterThan(40);
  });

  it('loses its shield to a grab', async () => {
    const { game, device, run } = await room();
    const riot = game.director.spawn('riot', at(0, 0, -8));
    run(1.3); // Turned to face the player: from behind, the riot unit itself is in the way.
    const { shield } = riot;
    run(0.1, () => aimAt(game, shield!.position));
    device.held.add('grab');
    run(0.1, () => aimAt(game, shield!.position));
    expect(game.grab.held?.type).toBe('riotShield');
    expect(riot.shield).toBeNull();
    expect(riot.active).toBe(true);
  });

  it('drones hover, and blow up what is near when they crash', async () => {
    const { game, run } = await room();
    const drone = game.director.spawn('drone', at(0, 2, 0));
    run(2);
    expect(drone.position.y).toBeGreaterThan(2);
    const agent = game.director.spawn('agent', at(drone.position.x + 1.5, 0, drone.position.z));
    pacify(agent);
    drone.tumble();
    drone.body.setLinearVelocity(at(0, -20, 0));
    run(0.8);
    expect(drone.alive).toBe(false);
    expect(agent.health).toBeLessThan(agent.maxHealth);
  });
});

describe('clinging', () => {
  it('drags a colleague along and throws both', async () => {
    const { game, device, run } = await room();
    const a = game.director.spawn('agent', at(0, 0, -13));
    const b = game.director.spawn('agent', at(1.2, 0, -12.6));
    [a, b].forEach(pacify);
    run(0.1, () => aimAt(game, a.position));
    device.held.add('grab');
    run(0.8);
    expect(game.grab.held === a && game.grab.cling.partner === b).toBe(true);
    expect(Vector3.Distance(a.position, b.position)).toBeLessThan(2);
    expect(b.health).toBe(b.maxHealth);
    device.held.clear();
    run(0.1);
    expect(a.velocity().length()).toBeGreaterThan(10);
    expect(b.velocity().length()).toBeGreaterThan(10);
  });

  it('holds on to a post until pulled hard enough', async () => {
    const { game, device, run } = await room([{ x: 0, z: -12, bottom: 0, top: 4 }]);
    const agent = game.director.spawn('agent', at(0.8, 0, -12));
    pacify(agent);
    let yanks = 0;
    game.events.on('yank', () => yanks++);
    run(0.1, () => aimAt(game, agent.position));
    device.held.add('grab');
    run(0.2);
    expect(game.grab.cling.stuck).toBe(true);
    device.move.y = -1; // Walk away with it.
    run(2.5);
    expect(yanks).toBe(1);
    expect(game.grab.cling.stuck).toBe(false);
    expect(game.grab.held === agent).toBe(true);
  });
});

describe('Riot Captain', () => {
  it('shrugs off throws at the shield and does not hurt himself by walking', async () => {
    const { game, run, captain } = await toBoss();
    for (const e of [...game.director.list]) if (e !== captain) game.director.remove(e);
    game.blasts.add = () => {}; // Shots set off barrels, and those do hurt him.
    run(6);
    expect(captain.health).toBe(captain.maxHealth);
  });

  it('is staggered by charging into something solid', async () => {
    const { game, run, captain } = await toBoss();
    const { startZ } = game.run!.segment;
    run(1);
    const wall = startZ - 0.5;
    captain.teleport(at(9, captain.def.height / 2 + 0.02, startZ + 6), Quaternion.RotationYawPitchRoll(Math.PI, 0, 0));
    game.player.teleport(at(9, 0.95, wall + 1.2));
    run(0.1);
    const boss = captain as unknown as { enter(move: string, seconds: number): void };
    boss.enter('chargeWindup', 0.1);
    let staggered = false;
    run(2, () => (staggered ||= captain.staggered));
    expect(staggered).toBe(true);
  });

  it('cannot be finished in one hit, and his defeat brings the next power, then the next district', async () => {
    const { game, device, run, captain } = await toBoss();
    captain.damage(100000);
    expect(captain.alive).toBe(true);
    game.destroy(captain);
    expect(captain.alive).toBe(false);
    run(7);
    expect(game.run!.outcome).toBeNull();
    expect(game.run!.phase).toBe('tier');
    expect(game.tier).toBe(2);
    expect(game.abilities.get(1)).toBe(game.burst);
    game.modifiers.add('echo');
    device.held.add('confirm');
    run(0.05);
    expect(game.run!.phase).toBe('play');
    expect(game.run!.district).toBe(1);
    expect(game.theme).toBe('subway');
    expect(game.modifiers.has('echo')).toBe(true);
  });

  it('stays in the arena', async () => {
    const { game, run, captain } = await toBoss();
    expect(captain).toBeInstanceOf(Captain);
    const { startZ, gateZ } = game.run!.segment;
    run(30);
    expect(captain.position.z).toBeGreaterThan(startZ);
    expect(captain.position.z).toBeLessThan(gateZ);
    expect(captain.position.y).toBeGreaterThan(0.5);
  });
});

describe('modifiers', () => {
  const EAST = at(8, 1, 0);

  /** Throw a body at a pacified agent and report the damage done to bystanders. */
  async function scene(id: string | null, thrown = 'crate') {
    const t = await room();
    const { game, run } = t;
    if (id) game.modifiers.add(id);
    const target = game.director.spawn('agent', at(8, 0, 0));
    const near = game.director.spawn('agent', at(11, 0, 1.5));
    const body: Entity = thrown === 'agent' ? game.director.spawn('agent', at(2, 0, 0)) : game.spawnProp(thrown, at(2, 1, 0));
    for (const e of [target, near]) pacify(e);
    if (thrown === 'agent') pacify(body as Enemy);
    run(0.1);
    return { ...t, target, near, body };
  }

  const toss = (s: Awaited<ReturnType<typeof scene>>, heldFor = 0) => {
    s.game.grab.heldFor = heldFor;
    hurl(s.body, EAST);
    s.game.events.emit('throw', { entity: s.body, others: [], velocity: s.body.velocity(), target: EAST, speed: 26, swing: 0 });
    s.run(1);
  };

  it('every one in the data has code behind it, and none is active in a new run', async () => {
    const { game } = await room();
    for (const m of MODIFIERS) game.modifiers.add(m.id);
    expect(game.modifiers.list).toHaveLength(MODIFIERS.length);
    game.modifiers.clear();
    expect(game.modifiers.list).toHaveLength(0);
    expect(() => game.modifiers.add('nope')).toThrow();
  });

  it.each([
    ['crush', 'crate', 2],
    ['volatile', 'agent', 0],
  ])('%s hurts bystanders where the throw lands', async (id, thrown, held) => {
    const plain = await scene(null, thrown);
    toss(plain, held);
    const bent = await scene(id, thrown);
    toss(bent, held);
    expect(plain.near.health).toBe(plain.near.maxHealth);
    expect(bent.near.health).toBeLessThan(bent.near.maxHealth);
  });

  it('crush needs the full hold', async () => {
    const s = await scene('crush');
    toss(s, 0.5);
    expect(s.near.health).toBe(s.near.maxHealth);
  });

  it('ricochet goes on to the next enemy', async () => {
    const s = await scene('ricochet');
    s.near.teleport(at(8, 0.9, 7), UP);
    toss(s);
    expect(s.near.health).toBeLessThan(s.near.maxHealth);
  });

  it('well pulls bystanders off their feet towards the landing', async () => {
    const s = await scene('well');
    const before = Vector3.Distance(s.near.position, s.target.position);
    let nearest = before;
    s.game.grab.heldFor = 0;
    hurl(s.body, EAST);
    let fell = false;
    s.run(1, () => {
      fell ||= s.near.state === 'tumble';
      nearest = Math.min(nearest, Vector3.Distance(s.near.position, at(8, 0.9, 0)));
    });
    expect(fell).toBe(true);
    expect(nearest).toBeLessThan(before - 0.7);
  });

  it('echo throws a second object at the same spot', async () => {
    const s = await scene('echo');
    s.game.player.teleport(at(0, 0.95, -4));
    const extra = s.game.spawnProp('crate', at(-2, 0.5, -3));
    s.run(0.2);
    toss(s);
    expect(extra.position.x).toBeGreaterThan(3);
  });

  it('hang slows the fall while carrying', async () => {
    const fall = async (id: string | null) => {
      const { game, device, run } = await room();
      if (id) game.modifiers.add(id);
      const crate = game.spawnProp('crate', at(1, 0.5, -15));
      run(0.2, () => aimAt(game, crate.position));
      device.held.add('grab');
      run(0.2);
      expect(game.grab.held === crate).toBe(true);
      game.player.teleport(at(0, 6, -20));
      run(0.8);
      return game.player.position.y;
    };
    expect(await fall('hang')).toBeGreaterThan((await fall(null)) + 1);
  });

  it('slip speeds the player up after a throw', async () => {
    const s = await scene('slip');
    s.device.move.y = 1;
    s.run(0.5);
    const { velocity } = s.game.player;
    const walk = Math.hypot(velocity.x, velocity.z);
    s.game.events.emit('throw', { entity: s.body, others: [], velocity: Vector3.Zero(), target: EAST, speed: 26, swing: 0 });
    s.run(0.4);
    expect(Math.hypot(velocity.x, velocity.z)).toBeGreaterThan(walk * 1.3);
  });

  it('soak swallows shots near the held body and hits harder for it', async () => {
    const { game, device, run } = await room();
    game.modifiers.add('soak');
    const crate = game.spawnProp('crate', at(1, 0.5, -15));
    run(0.2, () => aimAt(game, crate.position));
    device.held.add('grab');
    run(0.4);
    for (let i = 0; i < 3; i++) game.projectiles.fire(crate.position.add(at(1.5, 0.5, 0)), at(0, 0, 0.1), 5);
    run(0.05);
    expect(game.projectiles.count).toBe(0);
    device.held.clear();
    run(0.02);
    expect(crate.power).toBeGreaterThan(1.7);
  });

  it('siphon heals on a kill, and only when owned', async () => {
    for (const id of [null, 'siphon']) {
      const s = await scene(id);
      s.game.player.health = 60;
      s.game.destroy(s.target);
      expect(s.game.player.health).toBe(id ? 65 : 60);
    }
  });

  it('bowl knocks over enemies dodged through', async () => {
    for (const id of [null, 'bowl']) {
      const { game, device, run } = await room();
      if (id) game.modifiers.add(id);
      const agent = game.director.spawn('agent', at(0.4, 0, -17.5));
      pacify(agent);
      device.move.y = 1;
      device.held.add('dodge');
      let fell = false;
      run(0.5, () => (fell ||= agent.state === 'tumble'));
      expect(fell).toBe(id !== null);
    }
  });

  it('reflect sends dodged shots back at the shooter', async () => {
    const { game, device, run } = await room();
    game.modifiers.add('reflect');
    const agent = game.director.spawn('agent', at(0, 0, -8));
    pacify(agent);
    run(0.1);
    device.move.x = 1;
    device.held.add('dodge');
    run(0.05);
    game.projectiles.fire(game.player.position.add(at(0.3, 0, 0.8)), at(0, 0, -15), 8, agent);
    run(1);
    expect(agent.health).toBeLessThan(agent.maxHealth);
  });

  it('cool stops kills from raising heat', async () => {
    const { game } = await createGame({ seed: 4 });
    game.modifiers.add('cool');
    const { value } = game.run!.heat;
    game.destroy([...game.director.list][0]);
    expect(game.run!.heat.value).toBe(value);
  });
});

describe('explosives', () => {
  it('a fuel barrel hurts enemies around it, and one sets off the next', async () => {
    const { game, run } = await room();
    const first = game.spawnProp('fuel', at(0, 0.6, 0));
    const second = game.spawnProp('fuel', at(2.5, 0.6, 0));
    const agent = game.director.spawn('agent', at(5, 0, 0));
    pacify(agent);
    run(0.2);
    game.destroy(first);
    run(0.6);
    expect(second.disposed).toBe(true);
    expect(agent.health).toBeLessThan(agent.maxHealth);
  });
});

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { PhysicsShape } from '@babylonjs/core/Physics/v2/physicsShape';
import { beforeEach, describe, expect, it } from 'vitest';
import { BUILT } from '../src/city/models';
import { layOutCrossing } from '../src/city/plan';
import { RAIL } from '../src/city/rail';
import { CYCLE, Signals } from '../src/city/Signals';
import { BLADE_COUNT, bladeCut, FRONT_COUNT, frontCut, posterCut } from '../src/city/signs';
import { CROSSING, STREETS } from '../src/city/streets';
import { Vehicle } from '../src/city/Vehicle';
import { Walkers } from '../src/city/Walkers';
import { seeded } from '../src/core/random';
import { PROPS } from '../src/data';
import { propBounds } from '../src/entities/createProp';
import { Layer } from '../src/physics/PhysicsWorld';
import { createGame, seedRandom } from './harness';

const DT = 1 / 60;

async function downtown() {
  const { game } = await createGame({ seed: 1 });
  game.visit(layOutCrossing());
  const quiet = () => {
    for (const e of [...game.director.list]) game.entities.remove(e);
    game.director.clear();
    Object.assign(game.life as object, { respite: Infinity });
  };
  const run = (seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds; t += DT) {
      game.frame(DT);
      each?.();
    }
  };
  const life = () => game.life as NonNullable<typeof game.life>;
  return { game, quiet, run, life };
}

beforeEach(() => seedRandom(3));

describe('models built in code', () => {
  it('are closed in on by their collision boxes', () => {
    for (const type of ['sedan', 'suv', 'van', 'cab', 'citybus', 'bin', 'newsbox', 'mailbox']) {
      const p = BUILT[type]().build().positions as Float32Array;
      const { half, center } = propBounds(PROPS[type]);
      for (let c = 0; c < 3; c++) {
        let [lo, hi] = [Infinity, -Infinity];
        for (let i = c; i < p.length; i += 3) [lo, hi] = [Math.min(lo, p[i]), Math.max(hi, p[i])];
        const h = half.asArray()[c];
        const m = center.asArray()[c];
        // Wheels below, mirrors and roof signs stick out a little.
        expect(Math.abs(m + h - hi), `${type} ${c} top`).toBeLessThan(0.45);
        expect(Math.abs(m - h - lo), `${type} ${c} bottom`).toBeLessThan(0.45);
      }
    }
  });

  it('have normals of length one and sane indices', () => {
    for (const [name, make] of Object.entries(BUILT)) {
      const { positions, normals, indices } = make().build();
      const count = (positions as Float32Array).length / 3;
      expect(Math.max(...(indices as Uint32Array)), name).toBeLessThan(count);
      for (let i = 0; i < count; i += 7) expect(Math.hypot(...(normals as Float32Array).slice(i * 3, i * 3 + 3)), name).toBeCloseTo(1, 3);
    }
  });
});

describe('signs', () => {
  it('each have a place of their own on the sheet', () => {
    const cuts = [
      ...Array.from({ length: FRONT_COUNT }, (_, i) => frontCut(i)),
      ...Array.from({ length: BLADE_COUNT }, (_, i) => bladeCut(i)),
      ...Array.from({ length: 4 }, (_, i) => posterCut(i)),
    ].map((c) => c.uv);
    cuts.forEach(([l, b, r, t], i) => {
      expect(l).toBeGreaterThanOrEqual(0);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      expect(t).toBeLessThanOrEqual(1);
      for (const [l2, b2, r2, t2] of cuts.slice(i + 1)) expect(l < r2 && l2 < r && b < t2 && b2 < t).toBe(false);
    });
  });
});

describe('traffic lights', () => {
  it('never let both streets go, and give each its turn', () => {
    const s = new Signals();
    const seen = new Set<string>();
    for (s.time = 0; s.time < CYCLE * 2; s.time += 0.1) {
      const [x, z] = [s.state('x').light, s.state('z').light];
      expect(x === 'red' || z === 'red').toBe(true);
      seen.add(`x${x}`).add(`z${z}`);
    }
    expect(seen.size).toBe(6);
  });

  it('say how long is left', () => {
    const s = new Signals();
    const { left } = s.state('z');
    s.time += left + 0.01;
    expect(s.state('z').light).toBe('amber');
    s.time = CYCLE - 0.01;
    expect(s.state('z').light).toBe('red');
    expect(s.walk('z', 5)).toBe(false);
    s.time = CYCLE + 0.01;
    expect(s.walk('z', 9)).toBe(true);
  });
});

describe('people in the street', () => {
  const far = new Vector3(0, 30, 0);
  it('step into the road only when they may, unless they run for their lives', () => {
    const signals = new Signals();
    const walkers = new Walkers(signals, seeded(4), CROSSING);
    const road = { z: STREETS.curbZ, x: STREETS.curbX };
    for (let t = 0; t < 120; t += DT) {
      const before = walkers.all.map((w) => Math.abs(w.s) < road[w.axis]);
      signals.time += DT;
      walkers.update(DT, far);
      walkers.all.forEach((w, i) => {
        if (!before[i] && Math.abs(w.s) < road[w.axis]) expect(signals.state(w.axis).light).toBe('green');
      });
    }
  });

  it('run away from trouble, and calm down again', () => {
    const walkers = new Walkers(new Signals(), seeded(4), CROSSING);
    const point = new Vector3(12, 1, 20);
    const near = walkers.all.filter((w) => w.axis === 'z' && Math.hypot(w.x - 12, w.z - 20) < 20);
    expect(near.length).toBeGreaterThan(2);
    const before = near.map((w) => Math.abs(w.z - 20));
    walkers.scare(point);
    for (let t = 0; t < 2; t += DT) walkers.update(DT, far);
    near.forEach((w, i) => {
      expect(w.gait).toBe('run');
      expect(Math.abs(w.z - 20)).toBeGreaterThan(before[i]);
    });
    for (let t = 0; t < 10; t += DT) walkers.update(DT, far);
    expect(near.some((w) => w.gait === 'run')).toBe(false);
  });

  it('step aside for the player', () => {
    const walkers = new Walkers(new Signals(), seeded(4), CROSSING);
    const w = walkers.all.find((o) => o.axis === 'z' && o.s * o.way < 0 && Math.abs(o.s) > 20) as (typeof walkers.all)[number];
    const inWay = new Vector3(w.x, 0.95, w.z + w.way * 3);
    let closest = Infinity;
    for (let t = 0; t < 5; t += DT) {
      walkers.update(DT, inWay);
      closest = Math.min(closest, Math.hypot(w.x - inWay.x, w.z - inWay.z));
    }
    expect(closest).toBeGreaterThan(0.6);
  });
});

describe('downtown', () => {
  it('opens with cars that move, people, guards, all powers and no run', async () => {
    const { game, run, life, quiet } = await downtown();
    expect(game.run).toBeNull();
    expect(game.tier).toBe(4);
    expect(game.director.aliveCount).toBe(6);
    expect(life().walkers.all.length).toBeGreaterThan(60);
    quiet();
    const before = life().traffic.drivers.map((d) => ({ d, s: d.s }));
    expect(before.length).toBeGreaterThan(30);
    run(2);
    expect(before.filter(({ d, s }) => d.s > s + 4).length).toBeGreaterThan(before.length / 2);
  });

  it('keeps cars apart and behind the line on red for two full turns of the lights', async () => {
    const { game, life, quiet, run } = await downtown();
    quiet();
    // Out of everyone's way.
    game.player.reset(new Vector3(12, 1.1, -38));
    const { traffic, signals } = life();
    const was = new Map<unknown, number>();
    const passed = { x: 0, z: 0 };
    let worst = Infinity;
    run(CYCLE * 2, () => {
      for (const d of traffic.drivers) {
        const nose = d.s + d.car.length / 2;
        const last = was.get(d.car);
        if (last !== undefined && d.lane.stops.some((stop) => last <= stop && nose > stop)) {
          passed[d.lane.axis]++;
          expect(signals.state(d.lane.axis).light).not.toBe('red');
        }
        was.set(d.car, nose);
        for (const o of traffic.drivers) if (o.lane === d.lane && o.s > d.s) worst = Math.min(worst, o.s - d.s - (o.car.length + d.car.length) / 2);
      }
    });
    expect(worst).toBeGreaterThan(0.4);
    expect(passed.x).toBeGreaterThan(5);
    expect(passed.z).toBeGreaterThan(15);
  }, 30000);

  it('has drivers who brake for the player standing in the road', async () => {
    const { game, life, quiet, run } = await downtown();
    quiet();
    const at = new Vector3(5.2, 0.95, -20);
    game.player.reset(at);
    const health = game.player.health;
    run(12);
    expect(game.player.health).toBe(health);
    const behind = life().traffic.drivers.filter((d) => d.lane.at === 5.2 && d.s < -20 && d.s > -32);
    expect(behind.some((d) => d.car.speed < 0.5)).toBe(true);
  });

  it('runs over whoever steps out too late', async () => {
    const { game, life, quiet, run } = await downtown();
    quiet();
    run(DT);
    const d = life().traffic.drivers.find((o) => o.lane.axis === 'z' && Math.abs(o.s) < 58 && o.car.speed > 7);
    if (!d) throw new Error('no car at speed');
    const { z } = d.car.position;
    game.player.teleport(new Vector3(d.lane.at, 0.95, z + d.lane.way * (d.car.length / 2 + 1)));
    run(0.5);
    expect(game.player.health).toBeLessThan(game.player.maxHealth);
    // Off to the side, not under the wheels.
    run(1.5);
    expect(Math.abs(game.player.position.x - d.lane.at)).toBeGreaterThan(1);
  });

  it('turns a car into a heavy thing to throw once it is lifted', async () => {
    const { life, quiet, run } = await downtown();
    quiet();
    const { car } = life().traffic.drivers.find((d) => Math.abs(d.s) < 40 && d.car.type !== 'citybus') as { car: Vehicle };
    car.onGrabbed();
    expect(car.driven).toBe(false);
    run(DT);
    expect(life().traffic.drivers.some((d) => d.car === car)).toBe(false);
    car.onReleased();
    car.launch(new Vector3(0, 12, 0), Vector3.Zero(), 0);
    const y = car.position.y;
    run(0.4);
    expect(car.position.y).toBeGreaterThan(y + 1.5);
    run(5);
    expect(car.position.y).toBeLessThan(2.5);
  });

  it('lets cars be wrecked by a blast, and the others stop for the wreck', async () => {
    const { game, life, quiet, run } = await downtown();
    quiet();
    game.player.reset(new Vector3(12, 1.1, -38));
    const d = life().traffic.drivers.find((o) => o.lane.axis === 'z' && Math.abs(o.s) < 40) as { car: Vehicle; lane: { at: number; way: number } };
    game.hit(d.car, 500);
    expect(d.car.driven).toBe(false);
    run(15);
    expect(life().traffic.drivers.some((o) => o.lane === d.lane && o.car.speed < 0.5)).toBe(true);
  });

  it('runs trains by the clock that sweep the track clear', async () => {
    const { game, quiet, run } = await downtown();
    quiet();
    // On the track of the first one.
    game.player.reset(new Vector3(0, RAIL.top + 1, RAIL.tracks[0]));
    run(3);
    expect(game.player.position.y).toBeGreaterThan(RAIL.top + 0.5);
    const health = game.player.health;
    let heard = false;
    game.events.on('train', () => (heard = true));
    run(16);
    expect(heard).toBe(true);
    expect(game.player.health).toBeLessThan(health);
  });

  it('stands where it looks as if it stands: under the railway and on it', async () => {
    const { game } = await downtown();
    const cells = game.flow.freeCells();
    expect(cells.some((c) => Math.abs(c.z) < 1 && Math.abs(c.x) < 20 && c.y < 0.5)).toBe(true);
    expect(cells.some((c) => c.y > 5)).toBe(false);
    for (const [, x, z] of game.level.def.city?.guards ?? []) expect(cells.some((c) => Math.hypot(c.x - x, c.z - z) < 1.2)).toBe(true);
    for (const [x, z] of game.level.def.city?.drops ?? []) expect(cells.some((c) => Math.hypot(c.x - x, c.z - z) < 1.2)).toBe(true);
  });

  it('sends more agents some time after the last has fallen', async () => {
    const { game, run } = await downtown();
    for (const e of [...game.director.list]) game.destroy(e);
    run(5);
    expect(game.director.aliveCount).toBe(0);
    run(12);
    expect(game.director.aliveCount).toBeGreaterThan(3);
  });

  it('is a place to visit: the day goes on afterwards, and nothing is left behind', async () => {
    const { game } = await createGame({ seed: 1 });
    const bodies = () => game.physics.owners.size;
    const meshes = () => game.scene.meshes.length;
    game.visit(layOutCrossing());
    expect(game.run).toBeNull();
    game.visit(null);
    expect(game.life).toBeNull();
    expect(game.level.city).toBeNull();
    expect(game.run?.phase).toBeDefined();
    const first = [bodies(), meshes()];
    for (let i = 0; i < 2; i++) {
      game.visit(layOutCrossing());
      for (let k = 0; k < 120; k++) game.frame(DT);
      game.visit(null);
    }
    // Every day is laid out anew, so not to the last crate.
    expect(Math.abs(bodies() - first[0])).toBeLessThan(40);
    expect(Math.abs(meshes() - first[1])).toBeLessThan(60);
  });

  it('starts over at the same place when the player falls', async () => {
    const { game, run } = await downtown();
    game.player.hurt(1e6);
    run(0.1);
    expect(game.player.alive).toBe(true);
    expect(game.life).not.toBeNull();
    expect(game.director.aliveCount).toBe(6);
  });

  it('puts cars that drive fast in the layer that shoves the player aside', async () => {
    const { life, quiet, run } = await downtown();
    quiet();
    run(1);
    for (const { car } of life().traffic.drivers) {
      const [part = car.shape] = (car as unknown as { childShapes: PhysicsShape[] }).childShapes;
      if (car.speed > 3) expect(part.filterMembershipMask).toBe(Layer.Giant);
      if (car.speed < 2) expect(part.filterMembershipMask).toBe(Layer.Prop);
    }
  });
});

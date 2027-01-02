import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Exit } from '../src/city/Escape';
import { layOutLoop } from '../src/city/loop';
import { Sight } from '../src/city/Sight';
import { PLATFORM, STEPS, WAYS, type WayId } from '../src/city/ways';
import { WORKING } from '../src/city/Works';
import { Profile } from '../src/run/Profile';
import { createBot } from './bot';
import { createGame, seedRandom } from './harness';

const DT = 1 / 60;
const DEAD_ENDS = WAYS.filter((w) => w.pays).map((w) => w.id);

async function downtown(profile = new Profile()) {
  const t = await createGame({ room: layOutLoop(), populate: true, profile });
  const { game, device } = t;
  const day = () => game.escape as NonNullable<typeof game.escape>;
  const exit = (id: WayId) => day().exits.find((e) => e.way.id === id) as Exit;
  /** Time passes, with nobody around. */
  const quiet = (seconds: number, each?: () => boolean | void) => {
    for (let i = 0; i < seconds / DT; i++) {
      for (const e of [...game.director.list]) game.director.remove(e);
      if (each?.()) return;
      game.frame(DT);
    }
  };
  const put = (x: number, y: number, z: number) => game.player.reset(new Vector3(x, y, z));
  const open = (id: WayId) => {
    for (const lock of exit(id).locks) game.destroy(lock);
  };
  const walk = (x: number, z: number, seconds: number) => {
    quiet(seconds, () => {
      const p = game.player.position;
      game.camera.yaw = Math.atan2(x - p.x, z - p.z);
      device.move.y = 1;
      return Math.hypot(x - p.x, z - p.z) < 0.5;
    });
    device.move.y = 0;
  };
  /** Takes the first card, if there is one to take. */
  const take = () => {
    for (let i = 0; i < 400 && day().phase === 'pick'; i++) {
      if (i % 2) device.held.add('confirm');
      else device.held.delete('confirm');
      game.frame(DT);
    }
    device.held.clear();
  };
  return { ...t, day, exit, quiet, put, open, walk, take };
}

beforeEach(() => seedRandom(5));

describe('downtown', () => {
  it('has room for everyone and a way to everything', async () => {
    const { game } = await downtown();
    const { flow, level } = game;
    flow.compute(game.player.position);
    const reached = (x: number, z: number) => flow.isWalkable(new Vector3(x, 0, z)) && flow.direction(new Vector3(x, 0.2, z), new Vector3()) !== null;
    for (const { id, guards, locks } of WAYS) {
      for (const [type, x, z] of guards) expect(reached(x, z), `${id}: ${type} at ${x}, ${z}`).toBe(true);
      // In front of each lock there is somewhere to stand.
      if (id !== 'station') for (const [x, , z, yaw] of locks) expect([3, 5, 7, 9].some((d) => reached(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d)), `${id}: lock at ${x}, ${z}`).toBe(true);
    }
    const { drops, guards } = level.def.city ?? { drops: [], guards: [] };
    for (const [x, z] of drops) expect(flow.isWalkable(new Vector3(x, 0, z)), `landing at ${x}, ${z}`).toBe(true);
    for (const [type, x, z] of guards) expect(reached(x, z), `${type} at ${x}, ${z}`).toBe(true);
  });

  it('stays upright and inside while nobody plays', async () => {
    const { game, run } = await downtown();
    const { minX, maxX, minZ, maxZ } = game.level.def.bounds;
    run(6);
    for (const e of game.entities.all) {
      const { x, y, z } = e.position;
      // Traffic comes from farther away.
      if (e.type === 'lock' || ('driven' in e && e.driven)) continue;
      expect(x > minX - 1 && x < maxX + 1 && z > minZ - 1 && z < maxZ + 1 && y > -0.5 && y < 20, `${e.type} at ${x}, ${y}, ${z}`).toBe(true);
    }
  });

  it.each(DEAD_ENDS)('pays for finding out where the %s ends, and does not let anyone out', async (id) => {
    const { game, day, exit, quiet, open, put, take } = await downtown();
    const { way } = exit(id);
    const { pays } = way;
    put(way.at[0] + Math.sign(48 - way.at[0]) * 12, 1, way.at[1]);
    quiet(0.5);
    const before = day().fragments;
    const heat = day().heat.value;
    open(id);
    expect(day().heat.value).toBeGreaterThan(heat + 10);
    expect(day().known(way)).toBe('unknown');
    quiet(WORKING[id] + 0.5);
    expect(day().known(way)).toBe('dead');
    expect(day().fragments - before).toBe(pays?.fragments);
    expect(day().banner.title).toBe(way.lesson[0]);
    quiet(8);
    if (pays?.pick) {
      expect(day().phase).toBe('pick');
      take();
      expect(game.modifiers.list).toHaveLength(1);
    }
    expect(day().phase).toBe('play');
    // On top of it all, in every direction.
    for (const yaw of [0, 90, 180, 270]) {
      game.camera.yaw = (yaw * Math.PI) / 180;
      quiet(1.2);
    }
    expect(day().outcome).toBeNull();
  });

  it('can only be left by train, and only from the platform', async () => {
    const { day, quiet, open, put, walk, game } = await downtown();
    const { railway } = game.life as NonNullable<typeof game.life>;
    put(130, PLATFORM.top + 0.95, -5.9);
    quiet(50, () => day().outcome !== null);
    expect(day().outcome, 'trains do not stop by themselves').toBeNull();
    open('station');
    // In the street while it stands there.
    put(130, 1, 2);
    quiet(70, () => railway.due.waits);
    expect(railway.due.waits).toBe(true);
    quiet(1);
    expect(day().outcome).toBeNull();
    quiet(14);
    expect(railway.due.waits, 'it does not wait for ever').toBe(false);
    // Up the stairs for the next one.
    put(STEPS.x0 - 3, 1.1, STEPS.z);
    walk(STEPS.x1 + 1, STEPS.z, 6);
    walk(STEPS.x1 + 1, -5.9, 2);
    walk(132, -5.9, 5);
    expect(game.player.position.y).toBeGreaterThan(PLATFORM.top + 0.5);
    quiet(60, () => day().outcome !== null);
    expect(day().outcome).toBe('escaped');
    expect(day().known(WAYS[3])).toBe('right');
  }, 60_000);

  it('loses its trains for a while to every alarm at a dead end', async () => {
    const { game, day, quiet, open } = await downtown();
    const { railway } = game.life as NonNullable<typeof game.life>;
    open('station');
    quiet(WORKING.station + 0.1);
    expect(railway.due.next).toBeLessThan(60);
    open('tunnel');
    expect(railway.due.next).toBeGreaterThan(180);
    expect(day().banner.text).toContain('stops every train');
  });

  it('never leaves anyone on the platform with nothing to throw', async () => {
    const { game, quiet, put } = await downtown();
    const up = () => [...game.entities.all].filter((e) => e.kind === 'prop' && game.grab.canLift(e) && e.position.y > PLATFORM.top);
    put(130, PLATFORM.top + 0.95, -5.9);
    for (const e of up()) game.entities.remove(e);
    expect(up()).toHaveLength(0);
    quiet(4);
    expect(up().length).toBeGreaterThanOrEqual(4);
  });

  it('remembers', async () => {
    const { game, device, day, exit, quiet, open, put } = await downtown();
    expect(day().banner.title).toBe('Downtown');
    const { way } = exit('bridge');
    open('bridge');
    quiet(WORKING.bridge + 0.2);
    day().giveUp();
    game.reset();
    // The day starts over the way it always does.
    expect(day().phase).toBe('wake');
    quiet(0.5);
    device.held.add('confirm');
    quiet(1);
    device.held.clear();
    expect(day().phase).toBe('play');
    expect(exit('bridge').state).toBe('shut');
    expect(day().known(way)).toBe('dead');
    expect(day().banner).toMatchObject({ title: 'You remember', text: way.memory });
    // There is nothing to do there any more, and everywhere else there is.
    put(way.at[0] + 12, 1, way.at[1]);
    expect(day().objective).toBe(way.memory);
    expect(day().marks).toHaveLength(0);
    put(WAYS[2].at[0] - 12, 1, WAYS[2].at[1]);
    expect(day().marks).toHaveLength(2);
    // Once the right one is known, it is pointed out from anywhere.
    game.profile.learn('way:station');
    put(3.6, 1, -30);
    expect(day().marks).toMatchObject([{ exit: true }]);
    expect(day().objective).toContain(WAYS[3].name);
  });

  it('sends people to their posts as the player comes near, and takes them back behind', async () => {
    const { game, run, exit, put } = await downtown();
    const { way } = exit('checkpoint');
    game.player.hurt = () => undefined;
    expect(exit('checkpoint').waiting).toHaveLength(way.guards.length);
    put(way.at[0] - 40, 1, way.at[1]);
    run(1);
    expect(exit('checkpoint').waiting).toHaveLength(0);
    put(0, 1, -30);
    run(1);
    expect(exit('checkpoint').waiting).toHaveLength(way.guards.length);
  });

  it('hides only what stands behind a building', () => {
    const sight = new Sight([[0, 0, 40, 40]]);
    expect(sight.blocked(-10, 20, 50, 20)).toBe(true);
    expect(sight.blocked(-10, -10, 50, -10)).toBe(false);
    expect(sight.blocked(-10, 20, -2, 30)).toBe(false);
    // Just round the corner.
    expect(sight.blocked(-10, 2, 50, 2)).toBe(false);
  });
});

/** The point of it all: what one day teaches makes the next one shorter. Nobody is in the way here, so that only knowledge counts. */
describe('a second day', () => {
  it('goes better because of the first', async () => {
    const t = await downtown();
    const { game, day, exit, quiet } = t;
    /** Lives one day on what the map shows. What gets in reach of a throw is broken. */
    const live = (most: number) => {
      const act = createBot(t);
      const tried: WayId[] = [];
      quiet(most, () => {
        act();
        for (const { way } of day().exits) {
          const e = exit(way.id);
          const lock = e.locks.find((l) => l.alive);
          const near = Math.hypot(way.at[0] - game.player.position.x, way.at[1] - game.player.position.z) < 16;
          if (lock && near && (way.pays || game.player.position.y > PLATFORM.top)) {
            for (const l of e.locks) game.destroy(l);
            tried.push(way.id);
          }
        }
        return day().outcome !== null;
      });
      return { tried, time: day().time, outcome: day().outcome };
    };
    const first = live(400);
    expect(first.outcome).toBe('escaped');
    expect(first.tried.length).toBeGreaterThan(1);
    game.reset();
    const second = live(240);
    console.info(`first day ${first.tried.join(', ')} in ${first.time.toFixed(0)} s, second ${second.tried.join(', ')} in ${second.time.toFixed(0)} s`);
    expect(second.outcome).toBe('escaped');
    expect(second.tried).toEqual(['station']);
    expect(second.time).toBeLessThan(first.time / 2);
  }, 90_000);
});

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Exit } from '../src/city/Escape';
import type { Place } from '../src/city/Place';
import { PLACES } from '../src/city/places';
import { Layer } from '../src/physics/PhysicsWorld';
import { Profile } from '../src/run/Profile';
import { createBot } from './bot';
import { createGame, seedRandom } from './harness';

const DT = 1 / 60;

export async function visit(id: string, profile = new Profile(), choice = false) {
  const t = await createGame({ room: PLACES[id].layOut(), populate: true, profile, choice });
  const { game, device } = t;
  const day = () => game.escape as NonNullable<typeof game.escape>;
  const exit = (way: string) => day().exits.find((e) => e.way.id === way) as Exit;
  /** Time passes, with nobody around. */
  const quiet = (seconds: number, each?: () => boolean | void) => {
    for (let i = 0; i < seconds / DT; i++) {
      for (const e of [...game.director.list]) game.director.remove(e);
      if (each?.()) return;
      game.frame(DT);
    }
  };
  const put = (x: number, y: number, z: number) => game.player.reset(new Vector3(x, y, z));
  const open = (way: string) => {
    for (const lock of exit(way).locks) game.destroy(lock);
  };
  /** Presses the button until something else is going on. */
  const confirm = (phase: string) => {
    for (let i = 0; i < 400 && day().phase === phase; i++) {
      if (i % 2) device.held.add('confirm');
      else device.held.delete('confirm');
      game.frame(DT);
    }
    device.held.clear();
  };
  /** Right where one gets away. */
  const toMark = () => {
    const { mark } = day().where.away;
    put(mark[0], mark[1] + 0.3, mark[2]);
  };
  return { ...t, day, exit, quiet, put, open, confirm, toMark };
}

/** What holds for every place that is left on foot. */
export function testPlace(place: Place): void {
  const { id, ways, away } = place;
  const right = ways.filter((w) => !w.pays);
  const dead = ways.filter((w) => w.pays);
  beforeEach(() => seedRandom(5));

  describe(place.name, () => {
    it('has one way out among four', () => {
      expect(ways).toHaveLength(4);
      expect(right).toHaveLength(1);
      expect(away.by).toBe('foot');
    });

    it('has room for everyone and a way to everything', async () => {
      const { game } = await visit(id);
      const { flow, level } = game;
      flow.compute(game.player.position);
      const reached = (x: number, z: number) => flow.isWalkable(new Vector3(x, 0, z)) && flow.direction(new Vector3(x, 0.2, z), new Vector3()) !== null;
      for (const { id: way, guards, locks } of ways) {
        for (const [type, x, z] of guards) expect(reached(x, z), `${way}: ${type} at ${x}, ${z}`).toBe(true);
        for (const [x, , z, yaw] of locks) expect([3, 5, 7, 9].some((d) => reached(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d)), `${way}: lock at ${x}, ${z}`).toBe(true);
      }
      const { drops, guards } = level.def.city ?? { drops: [], guards: [] };
      for (const [x, z] of drops) expect(reached(x, z), `landing at ${x}, ${z}`).toBe(true);
      for (const [type, x, z] of guards) expect(reached(x, z), `${type} at ${x}, ${z}`).toBe(true);
      expect(reached(away.mark[0], away.mark[2]), 'the way out').toBe(true);
    });

    it('stays upright and inside while nobody plays', async () => {
      const { game, run } = await visit(id);
      const { minX, maxX, minZ, maxZ } = game.level.def.bounds;
      const still = [...game.entities.all].filter((e) => e.kind === 'prop' && !('driven' in e && e.driven)).map((e) => ({ e, x: e.position.x, z: e.position.z }));
      // Nothing stands in anything else, or it would be thrown out of it at once.
      run(1);
      for (const { e, x, z } of still) expect(Math.hypot(e.position.x - x, e.position.z - z), `${e.type} at ${x}, ${z}`).toBeLessThan(0.6);
      run(4);
      for (const { e, x, z } of still) expect(e.disposed, `${e.type} at ${x}, ${z}`).toBe(false);
      for (const e of game.entities.all) {
        const { x, y, z } = e.position;
        if (e.type === 'lock' || ('driven' in e && e.driven)) continue;
        expect(x > minX - 1 && x < maxX + 1 && z > minZ - 1 && z < maxZ + 1 && y > -1.5 && y < 20, `${e.type} at ${x}, ${y}, ${z}`).toBe(true);
      }
    });

    it.each(dead)('pays for finding out where the $name ends, and does not let anyone out', async (way) => {
      const { game, day, quiet, open, put, confirm, toMark } = await visit(id);
      const { pays } = way;
      put(way.guards[0][1], 1, way.guards[0][2]);
      quiet(0.5);
      const before = day().fragments;
      open(way.id);
      quiet(way.takes + 0.5);
      expect(day().known(way)).toBe('dead');
      expect(day().fragments - before).toBe(pays?.fragments);
      expect(day().banner.title).toBe(way.lesson[0]);
      quiet(8);
      if (pays?.pick) {
        expect(day().phase).toBe('pick');
        confirm('pick');
        expect(game.modifiers.list).toHaveLength(1);
      }
      expect(day().phase).toBe('play');
      toMark();
      quiet(2);
      expect(day().phase).toBe('play');
    });

    it('opens the right way slowly, later after an alarm, and brings its boss', async () => {
      const { game, day, exit, quiet, open, put, toMark } = await visit(id);
      const [way] = right;
      const wrong = dead[dead.length - 1];
      put(way.guards[0][1], 1, way.guards[0][2]);
      toMark();
      quiet(1);
      expect(day().phase, 'it is shut').toBe('play');
      put(way.guards[0][1], 1, way.guards[0][2]);
      open(wrong.id);
      quiet(1);
      open(way.id);
      quiet(3);
      expect(day().objective).toContain(away.by === 'foot' ? away.sealed : '');
      expect(exit(way.id).left).toBe(way.takes);
      expect(day().boss).toBeNull();
      // Power returns.
      for (let i = 0; i < place.alarm.seconds / DT && !exit(way.id).begun; i++) {
        for (const e of [...game.director.list]) game.director.remove(e);
        if (day().phase === 'pick') day().updateMenu(DT);
        game.player.health = game.player.maxHealth;
        game.frame(DT);
        if (day().phase === 'pick') break;
      }
      if (day().phase === 'play') {
        quiet(0.2);
        expect(exit(way.id).begun).toBe(true);
        expect(day().boss).not.toBeNull();
      }
    });
  });

  const gated = right.filter((w) => w.bar);
  it.runIf(gated.length > 0)('opens its gate on the next day too, if this one ended before', async () => {
    const { game, quiet, open, put } = await visit(id);
    const [way] = gated;
    game.reset();
    put(way.guards[0][1], 1, way.guards[0][2]);
    open(way.id);
    quiet(way.takes + 1, () => void (game.player.health = game.player.maxHealth));
    // From behind it straight through to the other side.
    const behind = new Vector3(...away.mark);
    const gate = new Vector3(...(way.bar?.pos ?? []));
    gate.y = behind.y;
    expect(game.physics.raycast(behind, gate.scale(2).subtract(behind), Layer.World)).toBeNull();
  });

  /** What one day teaches makes the next one shorter. Nobody is in the way here, so that only knowledge counts. */
  describe(`a second day in ${place.name}`, () => {
    it('goes better because of the first', async () => {
      const t = await visit(id);
      const { game, day, exit, quiet } = t;
      const live = (most: number) => {
        const act = createBot(t);
        const tried: string[] = [];
        quiet(most, () => {
          act();
          game.player.health = game.player.maxHealth;
          if (day().boss && 'leave' in (day().boss as object)) (day().boss as { leave(): void }).leave();
          for (const { way } of day().exits) {
            const e = exit(way.id);
            const near = Math.min(...way.locks.map(([x, , z]) => Math.hypot(x - game.player.position.x, z - game.player.position.z))) < 11;
            if (e.locks.some((l) => l.alive) && near) {
              for (const l of e.locks) game.destroy(l);
              tried.push(way.id);
            }
          }
          return day().phase === 'tier' || day().outcome !== null;
        });
        return { tried, time: day().time, through: day().phase === 'tier' || day().outcome === 'escaped' };
      };
      const first = live(420);
      game.reset();
      const second = live(200);
      process.stderr.write(`${id}: first day ${first.tried.join(', ')} in ${first.time.toFixed(0)} s, second ${second.tried.join(', ')} in ${second.time.toFixed(0)} s\n`);
      expect(first.through).toBe(true);
      expect(second.through).toBe(true);
      expect(second.tried).toEqual([right[0].id]);
      if (first.tried.length > 1) expect(second.time).toBeLessThan(first.time);
    }, 90_000);
  });
}

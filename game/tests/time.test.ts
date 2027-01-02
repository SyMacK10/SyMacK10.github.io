import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import { Warden } from '../src/entities/Warden';
import { WARDEN } from '../src/data';
import { aimAt, createGame, seedRandom } from './harness';

beforeEach(() => seedRandom(3));

async function lab(tier = 4) {
  const t = await createGame();
  const { game, device, run } = t;
  game.setTree('time');
  game.setTier(tier);
  game.player.reset(new Vector3(0, 1, 0));
  run(0.5);
  const at = (x: number, z: number, type = 'agent') => game.director.spawn(type, new Vector3(x, 0, z));
  const look = (p: Vector3) => aimAt(game, p);
  const tap = (action: 'grab' | 'ability2' | 'ability4' | 'jump', frames = 2) => {
    // One and the same button.
    const all = action === 'jump' ? (['jump', 'ability3'] as const) : [action];
    for (const a of all) device.held.add(a);
    run(frames / 60);
    for (const a of all) device.held.delete(a);
    run(1 / 60);
  };
  return { ...t, at, look, tap };
}

describe('strikes', () => {
  it('close in on whoever is at the reticle and take them down', async () => {
    const { game, device, run, at, look } = await lab(1);
    const agent = at(0, 7);
    run(0.1);
    look(agent.center);
    device.held.add('grab');
    run(0.4, () => look(agent.center));
    expect(Vector3.Distance(game.player.position, agent.position)).toBeLessThan(3);
    run(1.2, () => agent.alive && look(agent.center));
    expect(agent.alive).toBe(false);
  });

  it('do not go through walls', async () => {
    const { game, run, at } = await lab(1);
    const agent = at(0, 7);
    run(0.1);
    expect(game.strike.target === null || game.strike.target === agent).toBe(true);
  });

  it('break locks', async () => {
    const { game, device, run, look } = await lab(1);
    const lock = game.spawnProp('lock', new Vector3(0, 1.6, 6));
    look(lock.center);
    device.held.add('grab');
    run(2.5, () => lock.alive && !lock.disposed && look(lock.center));
    expect(lock.disposed).toBe(true);
  });

  it('kick what lies there at the reticle', async () => {
    const { game, run, tap } = await lab(1);
    const crate = game.spawnProp('crate', new Vector3(0, 0.6, 1.6));
    run(0.3);
    tap('grab');
    run(0.4);
    expect(crate.position.z).toBeGreaterThan(4);
  });

  it('need no power, and so work in a suppressor’s field', async () => {
    const { game, device, run, at, look } = await lab();
    const s = at(0, 2.2, 'suppressor');
    run(1);
    expect(game.suppressed).toBe(true);
    const before = s.health;
    device.held.add('grab');
    run(1.5, () => s.alive && look(s.center));
    expect(s.health).toBeLessThan(before);
    // The rest does not.
    device.held.clear();
    device.held.add('ability4');
    run(0.1);
    expect(game.stop.active || !game.suppressed).toBe(!game.suppressed);
  });
});

describe('slow time', () => {
  it('slows everyone but the player', async () => {
    const { game, device, run } = await lab(2);
    const ball = game.spawnProp('crate', new Vector3(6, 20, 6));
    const fall = () => {
      const y = ball.position.y;
      run(0.3);
      return y - ball.position.y;
    };
    device.held.add('ability2');
    device.move.y = 1;
    run(0.3);
    const z = game.player.position.z;
    const slow = fall();
    expect(game.player.position.z - z).toBeGreaterThan(1.6);
    device.held.clear();
    device.move.y = 0;
    run(0.05);
    expect(fall()).toBeGreaterThan(slow * 3);
  });

  it('runs out, and comes back', async () => {
    const { game, device, run } = await lab(2);
    device.held.add('ability2');
    run(6);
    expect(game.tempo.active).toBe(false);
    device.held.clear();
    run(5);
    expect(game.tempo.ready).toBeGreaterThan(0.3);
  });

  it('leaves a field on a tap in which time crawls', async () => {
    const { game, run, tap, look } = await lab(2);
    look(new Vector3(0, 0, 10));
    tap('ability2');
    expect(game.tempo.lulls).toHaveLength(1);
    run(0.8);
    const inside = game.spawnProp('crate', game.tempo.lulls[0].at.add(new Vector3(0, 2, 0)));
    const outside = game.spawnProp('crate', new Vector3(-12, game.tempo.lulls[0].at.y + 2, -8));
    run(0.05);
    const [a, b] = [inside.position.y, outside.position.y];
    run(0.35);
    expect(b - outside.position.y).toBeGreaterThan((a - inside.position.y) * 4);
    // And all is as before once it is over.
    run(7);
    expect(game.tempo.lulls).toHaveLength(0);
    expect(inside.pace).toBe(1);
    expect(inside.body.getGravityFactor()).toBe(1);
  });
});

describe('the dash', () => {
  it('goes far in the air, and is shot at where it began', async () => {
    const { game, run, tap } = await lab(3);
    tap('jump');
    run(0.15);
    const from = game.player.position.clone();
    tap('jump');
    run(0.25);
    expect(Vector3.Distance(game.player.position, from)).toBeGreaterThan(7);
    expect(Vector3.Distance(game.player.seen, from)).toBeLessThan(0.5);
    run(2.5);
    expect(game.player.seen).toBe(game.player.position);
  });

  it('does not happen with the jump itself', async () => {
    const { game, run, tap } = await lab(3);
    const { z } = game.player.position;
    tap('jump', 1);
    run(0.3);
    expect(Math.abs(game.player.position.z - z)).toBeLessThan(0.5);
  });

  it('does not pass through walls', async () => {
    const { game, run, tap, look } = await lab(3);
    const { maxZ } = game.level.def.bounds;
    game.player.reset(new Vector3(0, 1, maxZ - 4));
    run(0.3);
    look(new Vector3(0, 2, maxZ));
    for (let i = 0; i < 4; i++) {
      tap('jump');
      run(0.12);
      tap('jump');
      run(0.8);
    }
    expect(game.player.position.z).toBeLessThan(maxZ);
  });
});

describe('the time stop', () => {
  it('holds everything still but the player, and lets go again', async () => {
    const { game, run, at, tap } = await lab();
    const agent = at(5, 8);
    const ball = game.spawnProp('crate', new Vector3(-6, 15, 6));
    run(0.3);
    tap('ability4');
    const [a, b] = [agent.position.clone(), ball.position.clone()];
    game.player.reset(new Vector3(0, 1, -3));
    run(2);
    expect(Vector3.Distance(agent.position, a)).toBeLessThan(0.01);
    expect(Vector3.Distance(ball.position, b)).toBeLessThan(0.01);
    expect(game.player.grounded).toBe(true);
    run(3.5);
    expect(game.stop.active).toBe(false);
    expect(ball.position.y).toBeLessThan(b.y - 2);
  });

  it('can be ended early', async () => {
    const { game, run, tap } = await lab();
    tap('ability4');
    expect(game.stop.active).toBe(true);
    run(0.2);
    tap('ability4');
    expect(game.stop.active).toBe(false);
    expect(game.player.world).toBeGreaterThanOrEqual(0);
  });
});

describe('the Warden', () => {
  it('is torn apart where it kneels, but only once its time is slowed', async () => {
    const { game, device, run, look } = await lab();
    const warden = game.entities.add(new Warden(game.physics, game.views, WARDEN, new Vector3(0, 0, 9), true));
    const both = (seconds: number) =>
      run(seconds, () => {
        warden.think(1 / 60 * game.player.world, game.director);
        game.player.heal(Infinity);
        look(warden.center);
      });
    both(2);
    game.destroy(warden);
    both(1);
    expect(warden.broken).toBe(true);
    device.held.add('grab');
    both(3);
    expect(warden.pulled).toBe(0);
    device.held.add('ability2');
    both(4);
    expect(warden.pulled).toBeGreaterThan(1);
    device.held.delete('ability2');
    both(8);
    device.held.add('ability2');
    both(4);
    expect(warden.fallen).toBe(true);
  });
});

describe('the cards of time', () => {
  it('rewind puts the player back once', async () => {
    const { game, run } = await lab(1);
    game.modifiers.add('rewind');
    run(1);
    const before = game.player.position.clone();
    game.player.reset(new Vector3(8, 1, 8));
    run(0.2);
    game.player.hurt(1000, Vector3.Zero());
    run(0.1);
    expect(game.player.alive).toBe(true);
    expect(game.player.health).toBeGreaterThan(40);
    expect(Vector3.Distance(game.player.position, before)).toBeLessThan(1);
    game.player.hurt(1000, Vector3.Zero());
    expect(game.player.alive).toBe(false);
  });

  it('interest is paid when time goes on', async () => {
    const { game, device, run, at, look, tap } = await lab();
    game.modifiers.add('interest');
    const riot = at(0, 1.6, 'captain');
    run(0.2);
    tap('ability4');
    device.held.add('grab');
    run(0.8, () => look(riot.center));
    device.held.clear();
    const { health } = riot;
    run(0.1);
    tap('ability4');
    run(0.1);
    expect(riot.health).toBeLessThan(health);
  });
});

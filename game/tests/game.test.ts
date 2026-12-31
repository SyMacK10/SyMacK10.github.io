import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import type { Entity } from '../src/entities/Entity';
import { PLAZA } from '../src/data';
import { Layer } from '../src/physics/PhysicsWorld';
import { createGame } from './harness';

const up = (e: Entity) => Vector3.Up().applyRotationQuaternion(e.view.mesh.rotationQuaternion as Quaternion).y;

/** Turn the view so the reticle sits on a point. */
function aimAt(game: Awaited<ReturnType<typeof createGame>>['game'], p: Vector3) {
  for (let i = 0; i < 8; i++) {
    const d = p.subtract(game.camera.position);
    game.camera.yaw = Math.atan2(d.x, d.z);
    game.camera.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    game.camera.look(0, 0, 0);
    game.camera.update(1, game.player, game.tuning.get('cameraDistance'));
  }
}

describe('player', () => {
  it('runs, jumps and dodges', async () => {
    const { game, device, run } = await createGame();
    run(0.3);
    expect(game.player.grounded).toBe(true);
    device.move.y = 1;
    const z = game.player.position.z;
    run(1);
    expect(game.player.position.z - z).toBeGreaterThan(5.5);
    device.move.y = 0;
    run(0.3);
    device.held.add('jump');
    let top = 0;
    run(1.2, () => (top = Math.max(top, game.player.position.y)));
    device.held.clear();
    expect(top).toBeGreaterThan(2.3);
    expect(game.player.grounded).toBe(true); // Holding the button does not bounce.
    device.move.x = 1;
    run(0.2);
    const x = game.player.position.x;
    device.held.add('dodge');
    run(0.2);
    expect(game.player.position.x - x).toBeGreaterThan(2.5);
  });

  it('climbs a ramp and stays on the ground coming back down', async () => {
    const { game, device, run } = await createGame();
    game.player.teleport(new Vector3(-8, 1, 6));
    run(0.3);
    device.move.y = 1;
    run(2);
    expect(game.player.position.y).toBeGreaterThan(3.8);
    device.move.y = -1;
    let airborne = 0;
    run(1.8, () => (airborne += game.player.grounded ? 0 : 1));
    expect(game.player.position.y).toBeLessThan(1.1);
    expect(airborne).toBeLessThanOrEqual(2);
  });
});

describe('camera', () => {
  it('never enters or crosses a wall, from anywhere, looking anywhere', async () => {
    const { game } = await createGame();
    const cells = game.director.flow.freeCells();
    let pulledIn = 0;
    for (let i = 0; i < 1500; i++) {
      const cell = cells[(i * 7919) % cells.length];
      game.player.teleport(cell.add(new Vector3(0, 0.95, 0)));
      game.camera.yaw = (i * 2.399) % (Math.PI * 2);
      game.camera.pitch = ((i * 0.618) % 1) * 2.6 - 1.3;
      game.camera.look(0, 0, 0);
      game.camera.update(1, game.player, 4);
      const c = game.camera.position;
      for (const s of game.plaza.solids) {
        const local = c.subtract(s.center).applyRotationQuaternion(Quaternion.Inverse(s.rotation));
        const gap = Math.max(
          Math.abs(local.x) - s.half.x,
          Math.abs(local.y) - s.half.y,
          Math.abs(local.z) - s.half.z,
        );
        // The near plane's far corner is about 0.1 m from the lens.
        expect(gap).toBeGreaterThan(0.1);
      }
      const shoulder = c.add(game.camera.forward.scale(game.camera.distance));
      expect(game.physics.raycast(game.player.position, shoulder, Layer.World)).toBeNull();
      expect(game.physics.raycast(shoulder, c, Layer.World)).toBeNull();
      if (game.camera.distance < 3.9) pulledIn++;
    }
    expect(pulledIn).toBeGreaterThan(100);
  });
});

describe('camera shake', () => {
  it('leaves the horizon level when it ends', async () => {
    const { game, device, run } = await createGame();
    game.camera.look(0, 0.6, 1);
    game.camera.addShake(1);
    run(1, () => game.camera.camera.getViewMatrix(true));
    device.look.x = 0.05;
    device.look.y = -0.01;
    run(0.7, () => game.camera.camera.getViewMatrix(true));
    const right = game.camera.camera.getDirection(new Vector3(1, 0, 0));
    expect(Math.abs(right.y)).toBeLessThan(1e-6);
    expect(Math.abs(game.camera.camera.getViewMatrix(true).m[4])).toBeLessThan(1e-6);
  });
});

describe('grab and launch', () => {
  it('outlines the body nearest the reticle at any height, and never lifts the car', async () => {
    const { game, device, run } = await createGame();
    game.player.teleport(new Vector3(0, 0.95, -10));
    const low = game.spawnProp('crate', new Vector3(1, 0.46, -16));
    const high = game.spawnProp('crate', new Vector3(1, 5.96, -20));
    const car = game.spawnProp('car', new Vector3(-6, 0.66, -14));
    run(0.4);
    for (const e of [low, high, car]) {
      aimAt(game, e.position);
      run(1 / 60);
      expect(game.grab.target === e).toBe(true); // Not toBe(e): a failure would print the whole scene.
      expect(game.grab.canLift(e)).toBe(e !== car);
    }
    device.held.add('grab');
    run(0.2);
    expect(game.grab.held === null).toBe(true);
  });

  it('does not target through walls or out of range', async () => {
    const { game, run } = await createGame();
    game.player.teleport(new Vector3(-9, 0.95, -10));
    const hidden = game.spawnProp('crate', new Vector3(-9, 0.46, -4.5));
    run(0.3);
    aimAt(game, hidden.position);
    run(1 / 60);
    expect(game.grab.target === null).toBe(true);
    game.player.teleport(new Vector3(0, 0.95, -10));
    const far = game.spawnProp('crate', new Vector3(1, 0.46, -24));
    run(0.3);
    aimAt(game, far.position);
    run(1 / 60);
    expect(game.grab.target === far).toBe(true);
    game.tuning.set('grabRange', 8);
    run(1 / 60);
    expect(game.grab.target === null).toBe(true);
  });

  it.each(['crate', 'bench', 'heavyCrate'])('floats a %s ahead, then lands it on the reticle', async (type) => {
    const { game, device, run } = await createGame();
    const events: string[] = [];
    for (const name of ['grab', 'throw', 'impact'] as const) game.events.on(name, () => events.push(name));
    game.player.teleport(new Vector3(-20, 0.95, -25));
    const body = game.spawnProp(type, new Vector3(-20, 0.75, -20));
    run(0.5);
    aimAt(game, body.position);
    run(1 / 60);
    device.held.add('grab');
    run(1.5);
    expect(game.grab.held === body).toBe(true);
    const before = game.player.position.clone();
    expect(Vector3.Distance(body.position, before)).toBeLessThan(6);
    expect(Vector3.Distance(body.position, before)).toBeGreaterThan(2);
    // The held body must not shove the player.
    expect(Vector3.Distance(before, new Vector3(-20, 0.95, -25))).toBeLessThan(0.2);

    const spot = new Vector3(-20, 3, -12); // On the face of the building.
    aimAt(game, spot);
    run(1.2);
    aimAt(game, spot);
    device.held.clear();
    let closest = Infinity;
    run(1, () => (closest = Math.min(closest, Vector3.Distance(body.position, spot))));
    expect(events.slice(0, 2)).toEqual(['grab', 'throw']);
    expect(events).toContain('impact');
    expect(closest).toBeLessThan(1.3);
  });

  it('turns the held body see-through only while it covers the reticle', async () => {
    const { game, device, run } = await createGame();
    const crate = game.spawnProp('crate', new Vector3(0.6, 0.46, -5));
    run(0.4);
    aimAt(game, crate.position);
    run(1 / 60);
    device.held.add('grab');
    run(1);
    expect(crate.view.mesh.isVisible).toBe(false); // Swapped for the ghost.
    device.look.x = 0.12;
    run(0.5);
    expect(crate.view.mesh.isVisible).toBe(true); // Trailing behind the swing.
    device.look.x = 0;
    device.held.clear();
    run(0.1);
    expect(crate.view.mesh.isVisible).toBe(true);
  });

  it('a camera swing throws harder', async () => {
    const speeds: number[] = [];
    for (const swing of [0, 0.1]) {
      const { game, device, run } = await createGame();
      game.events.on('throw', (e) => speeds.push(e.speed));
      const crate = game.spawnProp('crate', new Vector3(0.6, 0.46, -5));
      run(0.4);
      aimAt(game, crate.position);
      run(1 / 60);
      device.held.add('grab');
      run(0.6);
      device.look.x = swing;
      run(0.25);
      device.held.clear();
      run(1 / 60);
    }
    expect(speeds[1]).toBeGreaterThan(speeds[0] * 1.3);
  });

  it('keeps holding through a pause and launches on the next release', async () => {
    const { game, device, run } = await createGame();
    const crate = game.spawnProp('crate', new Vector3(0.6, 0.46, -5));
    run(0.4);
    aimAt(game, crate.position);
    run(1 / 60);
    device.held.add('grab');
    run(0.5);
    game.setPaused(true);
    run(0.2);
    game.setPaused(false);
    run(0.3);
    expect(game.grab.held === crate).toBe(true);
    device.held.add('grab');
    run(0.1);
    device.held.clear();
    run(0.1);
    expect(game.grab.held === null).toBe(true);
  });
});

describe('impacts', () => {
  it('hurt both bodies', async () => {
    const { game, run } = await createGame();
    const crate = game.spawnProp('crate', new Vector3(0, 1, -26));
    const bench = game.spawnProp('bench', new Vector3(0, 0.31, -14));
    run(0.1);
    bench.teleport(new Vector3(0, 1, -14), Quaternion.Identity());
    crate.launch(new Vector3(0, 1, 30), Vector3.Zero(), 0);
    run(0.6);
    expect(crate.health).toBeLessThan(crate.maxHealth);
    expect(bench.health).toBeLessThan(bench.maxHealth);
  });
});

describe('feel', () => {
  it('freezes the world briefly and shakes the camera when a throw hits an enemy', async () => {
    const { game, run } = await createGame();
    const enemy = game.director.spawn('grunt', new Vector3(0, 0, -16));
    const crate = game.spawnProp('crate', new Vector3(0, 1, -26));
    run(0.1);
    let hit = false;
    game.events.on('impact', (e) => (hit ||= e.a === enemy || e.b === enemy));
    crate.launch(enemy.position.subtract(crate.position).normalize().scale(30), Vector3.Zero(), 0);
    for (let i = 0; i < 60 && !hit; i++) run(1 / 60);
    expect(hit).toBe(true);
    const at = crate.position.clone();
    const turn = game.camera.camera.rotation.clone();
    run(2 / 60);
    expect(Vector3.Distance(crate.position, at)).toBe(0);
    expect(Vector3.Distance(game.camera.camera.rotation, turn)).toBeGreaterThan(1e-4);
    run(0.3);
    expect(Vector3.Distance(crate.position, at)).toBeGreaterThan(0.05);
    expect(['tumble', 'dead', 'rise']).toContain(enemy.state);
  });
});

describe('dodge', () => {
  it('avoids damage while it lasts', async () => {
    const { game, device, run } = await createGame();
    run(0.2);
    device.held.add('dodge');
    run(2 / 60);
    game.player.damage(30);
    expect(game.player.health).toBe(game.player.maxHealth);
    run(0.4);
    game.player.damage(30);
    expect(game.player.health).toBe(game.player.maxHealth - 30);
  });
});

describe('enemies', () => {
  it('chase around obstacles and shoot', async () => {
    const { game, run } = await createGame();
    game.player.teleport(new Vector3(-22, 0.95, 8));
    const enemy = game.director.spawn('grunt', new Vector3(-22, 0, -15)); // Building in between.
    let shots = 0;
    run(12, () => (shots = Math.max(shots, game.projectiles.count)));
    expect(Vector3.Distance(enemy.position, game.player.position)).toBeLessThan(12);
    expect(up(enemy)).toBeGreaterThan(0.99);
    expect(shots).toBeGreaterThan(0);
  });

  it('tumble when held and thrown, then stand back up', async () => {
    const { game, device, run } = await createGame();
    const enemy = game.director.spawn('grunt', new Vector3(1, 0, -3));
    run(0.1);
    aimAt(game, enemy.position);
    run(1 / 60);
    device.held.add('grab');
    let tilt = 1;
    run(0.8, () => (tilt = Math.min(tilt, up(enemy))));
    expect(game.grab.held === enemy).toBe(true);
    expect(tilt).toBeLessThan(0.9);
    game.grab.cancel(); // Set down rather than thrown, so it survives.
    device.held.clear();
    expect(enemy.state).toBe('tumble');
    run(6);
    expect(enemy.state).toBe('stand');
    expect(up(enemy)).toBeGreaterThan(0.99);
  });

  it('die when thrown at a wall, then respawn', async () => {
    const { game, device, run } = await createGame();
    const deaths: string[] = [];
    game.events.on('death', (e) => deaths.push(e.kind));
    game.player.teleport(new Vector3(-20, 0.95, -25));
    const enemy = game.director.spawn('grunt', new Vector3(-20, 0, -20));
    run(0.1);
    aimAt(game, enemy.position);
    run(1 / 60);
    device.held.add('grab');
    run(0.8);
    aimAt(game, new Vector3(-20, 3, -12));
    device.held.clear();
    run(1);
    expect(deaths).toEqual(['enemy']);
    expect(enemy.grabbable).toBe(false);
    run(2);
    expect(game.director.list.size).toBe(0);
    run(3);
    expect(game.director.list.size).toBe(1);
  });
});

describe('room', () => {
  it('resets when the player dies', async () => {
    const { game, run } = await createGame(true);
    const bodies = game.entities.all.size;
    expect(bodies).toBe(PLAZA.props.length + PLAZA.enemies.length);
    run(1);
    game.spawnStress(5, 10);
    const deaths: string[] = [];
    game.events.on('death', (e) => deaths.push(e.kind));
    game.player.damage(1000);
    run(1 / 60);
    expect(deaths).toContain('player');
    expect(game.resets).toBe(1);
    expect(game.player.health).toBe(game.player.maxHealth);
    expect(game.entities.all.size).toBe(bodies);
  });

  it('starts at rest: nothing moves or breaks on its own', async () => {
    const { game, run } = await createGame(true);
    const props = [...game.entities.all].filter((e) => e.kind === 'prop');
    const start = props.map((p) => p.position.clone());
    for (const e of game.director.list) game.entities.remove(e);
    game.director.clear();
    run(2);
    props.forEach((p, i) => {
      expect(p.health).toBe(p.maxHealth);
      expect(Vector3.Distance(p.position, start[i])).toBeLessThan(0.1);
    });
  });

  it('survives the stress load with every body inside the plaza', async () => {
    const { game, device, run } = await createGame(true);
    game.spawnStress(20, 150);
    device.move.y = 1;
    device.look.x = 0.02;
    let worst = 0;
    run(8, () => (worst = Math.max(worst, game.projectiles.count)));
    for (const e of game.entities.all) {
      const p = e.position;
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(PLAZA.halfSize + 0.5);
      expect(p.y).toBeGreaterThan(-0.5);
    }
    expect(worst).toBeLessThan(30);
  });
});

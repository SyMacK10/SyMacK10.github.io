import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Boss } from '../src/entities/Boss';
import { Controller } from '../src/entities/Controller';
import { Warden } from '../src/entities/Warden';
import type { Entity } from '../src/entities/Entity';
import { Layer } from '../src/physics/PhysicsWorld';
import { FlowField } from '../src/world/FlowField';
import { ENEMIES } from '../src/data';
import type { TestGame } from './harness';
import { wrapAngle } from '../src/core/math';

export interface BotOptions {
  /** Radians per second the view can turn, and the error left when it fires. */
  turn?: number;
  sloppy?: number;
  /** Chance per incoming threat check of dodging. */
  dodge?: number;
}

/** A middling player: walks to the gate, throws whatever is near at whatever matters, dodges now and then. */
export function createBot({ game, device }: TestGame, { turn = 4, sloppy = 0.03, dodge = 0.02 }: BotOptions = {}) {
  const { radius, height } = ENEMIES.agent;
  let route: FlowField | null = null;
  let routeLevel: unknown = null;
  let held = 0;
  let replan = 0;
  let rest = 0;
  const way = new Vector3();

  const steer = (to: Vector3, dt: number): number => {
    const d = to.subtract(game.camera.position);
    const yaw = wrapAngle(Math.atan2(d.x, d.z) - game.camera.yaw);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)) - game.camera.pitch;
    const cap = turn * dt;
    device.look.x = Math.max(-cap, Math.min(cap, yaw * 0.35));
    device.look.y = Math.max(-cap, Math.min(cap, pitch * 0.35));
    return Math.hypot(yaw, pitch);
  };
  const clear = (p: Vector3) => !game.physics.raycast(game.camera.position, p, Layer.World);
  const walk = (goal: Vector3 | null, dt: number) => {
    const p = game.player.position;
    if (routeLevel !== game.level) {
      routeLevel = game.level;
      route = new FlowField(game.level.solids, game.level.def.bounds, radius + 0.05, height);
    }
    replan -= dt;
    if (goal && route && replan <= 0) {
      replan = 0.4;
      const heavy = [...game.entities.all].filter((e) => e.kind === 'prop' && e.mass > 300 && Number.isFinite(e.mass));
      route.setObstacles([...heavy.map((e) => e.getBox()), ...game.director.barriers()], 0.45);
      route.compute(goal);
    }
    device.move.x = device.move.y = 0;
    if (!goal || !route?.direction(p, way)) return;
    const s = Math.sin(game.camera.yaw);
    const c = Math.cos(game.camera.yaw);
    device.move.x = way.x * c - way.z * s;
    device.move.y = way.x * s + way.z * c;
  };

  /** Off the rails when a train is coming: which way, or 0. */
  const offTrack = (): number => {
    const { trains, layout } = game.run!;
    const { x } = game.player.position;
    const at = layout.def.trains?.find((t, i) => Math.abs(x - t.x) < 2.6 && trains!.due(i) < 1.7);
    return at ? -Math.sign(at.x) : 0;
  };

  const act = (dt: number): void => {
    const { run, player, grab } = game;
    if (!run) return;
    device.held.clear();
    device.look.x = device.look.y = 0;
    if (run.phase === 'pick' || run.phase === 'tier') {
      device.move.x = device.move.y = 0;
      if (Math.random() < 0.05) device.held.add('confirm');
      return;
    }
    if (run.phase === 'over' || run.settled) return;

    const p = player.position;
    const boss = run.boss instanceof Warden || run.boss instanceof Boss ? run.boss : null;
    if (boss instanceof Warden && boss.broken && finish(boss)) return;
    const enemies: Entity[] = [...game.director.list].filter((e) => e.alive && !e.held);
    if (boss instanceof Warden) enemies.push(boss);
    if (game.tier > 1 && Math.random() < 0.004 && enemies.some((e) => Vector3.Distance(e.position, p) < 6)) device.held.add('ability2');
    if (game.tier > 3 && Math.random() < 0.004 && enemies.length > 2) device.held.add('ability4');
    const near = enemies.filter((e) => Vector3.Distance(e.position, p) < 18 && clear(e.center));
    near.sort((a, b) => Vector3.Distance(a.position, p) - Vector3.Distance(b.position, p));
    const lock = run.gate?.locks.find((l) => l.alive && Vector3.Distance(l.position, p) < 26 && clear(l.position));
    if (Math.random() < dodge && (near.length > 0 || game.telegraphs.count > 0)) device.held.add('dodge');

    if (game.suppressed) {
      // Nothing works in here: get out.
      const from = enemies.filter((e) => e.type === 'suppressor' || e === boss).sort((a, b) => Vector3.Distance(a.position, p) - Vector3.Distance(b.position, p))[0];
      if (from) {
        const { startZ, gateZ } = run.segment;
        const flat = p.subtract(from.position);
        flat.y = 0;
        const out = flat.normalize().scaleInPlace(12).addInPlace(p);
        out.z = Math.max(startZ + 4, Math.min(gateZ - 4, out.z));
        if (Math.abs(out.z - p.z) < 3) out.x += p.x > 0 ? -10 : 10;
        steer(from.position, dt);
        push(out.subtract(p));
        return;
      }
    }

    if (grab.held) {
      held += dt;
      device.held.add('grab');
      const main = boss instanceof Controller && !boss.open ? near.find((e) => boss.links.includes(e as never)) : near.find((e) => e === boss);
      const target: Entity | undefined = main ?? (lock && (near.length < 3 || held > 1.2) ? lock : near[0]) ?? lock;
      if (target && held > 0.35) {
        const at = target.center.clone();
        if (steer(at, dt) < sloppy + 0.02) device.held.delete('grab');
      } else if (held > 6) device.held.delete('grab');
      walk(target ? null : goal(), dt);
      if (target) weave();
      return;
    }
    held = 0;
    // Shields first, then people, then furniture.
    let ammo: Entity | null = null;
    let best = Infinity;
    for (const e of game.entities.all) {
      if (!e.grabbable || !grab.canLift(e) || e.held) continue;
      const d = Vector3.Distance(e.position, p);
      if (d > 13) continue;
      const score = d - (e.kind === 'enemy' ? 3 : 0) + (e.position.z < p.z - 4 ? 6 : 0);
      if (score < best && clear(e.center)) {
        best = score;
        ammo = e;
      }
    }
    const wanted = near.length > 0 || lock !== undefined;
    if (wanted && ammo) {
      const off = steer(ammo.center, dt);
      if (off < 0.12 && grab.target && grab.canLift(grab.target)) device.held.add('grab');
      walk(goal(), dt);
      if (near.length > 0) weave();
    } else {
      steer(goal().add(new Vector3(0, 1.5, 0)), dt);
      walk(goal(), dt);
    }

    /** Pull the broken Warden loose, then throw it over the side. */
    function finish(warden: Warden): boolean {
      if (grab.held === warden) {
        held += dt;
        const side = Math.sign(warden.position.x || 1);
        steer(new Vector3(side * 60, 6, player.position.z), dt);
        if (held < 2) device.held.add('grab');
        device.move.x = device.move.y = 0;
        return true;
      }
      if (held > 0) rest = 3;
      held = 0;
      rest -= dt;
      if (rest > 0) {
        // Let it fly.
        device.move.x = device.move.y = 0;
        return true;
      }
      const far = Vector3.Distance(warden.position, player.position);
      const off = steer(warden.position, dt);
      walk(far > 13 || !clear(warden.position) ? warden.position : null, dt);
      if (far < 14 && off < 0.15 && (grab.tear.target || (grab.target === warden && Math.random() < 0.2))) device.held.add('grab');
      return true;
    }

    /** Nobody stands still in a gunfight. */
    function weave(): void {
      const t = run?.time ?? 0;
      device.move.x = device.move.x * 0.4 + Math.sign(Math.sin(t * 1.3)) * 0.9;
      device.move.y = device.move.y * 0.7 + Math.cos(t * 0.45) * 0.3;
      const length = Math.max(1, Math.hypot(device.move.x, device.move.y));
      device.move.x /= length;
      device.move.y /= length;
      const deck = run?.layout.def.deck;
      if (deck && Math.abs(player.position.x) > deck - 2.5) push(new Vector3(-player.position.x, 0, 0));
    }

    /** Straight in a direction of the world. */
    function push(to: Vector3): void {
      const length = Math.hypot(to.x, to.z) || 1;
      const s = Math.sin(game.camera.yaw);
      const c = Math.cos(game.camera.yaw);
      device.move.x = (to.x * c - to.z * s) / length;
      device.move.y = (to.x * s + to.z * c) / length;
    }

    function goal(): Vector3 {
      if (boss) {
        // Round the arena, on the far side of whoever holds it.
        const { startZ } = run!.segment;
        const wide = Math.min(13, (run!.layout.def.deck ?? 99) - 3);
        const away = Math.atan2(player.position.x - boss.position.x, player.position.z - boss.position.z) + 0.5;
        return new Vector3(Math.sin(away) * wide, 0, startZ + 24 + Math.cos(away) * 13);
      }
      if (!run?.gate) return new Vector3(Math.sin((run?.time ?? 0) * 0.3) * 10, 0, (run?.segment.startZ ?? 0) + 22);
      if (run.gate.open) return new Vector3(0, 0, run.gate.z + 5);
      const next = run.gate.locks.find((l) => l.alive);
      return new Vector3(next?.position.x ?? 0, 0, run.gate.z - 11);
    }
  };

  return (dt = 1 / 60): void => {
    act(dt);
    const way = game.run?.phase === 'play' ? offTrack() : 0;
    if (!way) return;
    device.move.x = way * Math.cos(game.camera.yaw);
    device.move.y = way * Math.sin(game.camera.yaw);
  };
}

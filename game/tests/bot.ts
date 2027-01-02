import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Boss } from '../src/entities/Boss';
import { Controller } from '../src/entities/Controller';
import { Warden } from '../src/entities/Warden';
import type { Entity } from '../src/entities/Entity';
import { Layer } from '../src/physics/PhysicsWorld';
import { FlowField } from '../src/world/FlowField';
import { ENEMIES } from '../src/data';
import type { Exit } from '../src/city/Escape';
import { PLATFORM, STEPS } from '../src/city/ways';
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
      // Somebody stands right there: as if they did not.
      if (!route.direction(p, way) && p.y > 0.5) {
        route.setObstacles([], 0.45);
        route.compute(goal);
      }
    }
    device.move.x = device.move.y = 0;
    if (!goal) return;
    if (!route?.direction(p, way)) {
      // Down on the tracks: up again, on the side where the lights are. Or on top of something: off it.
      if (p.y > 0.5) goal.subtractToRef(p, way).normalize();
      else way.set(0, 0, -Math.sign(p.z));
      if (p.y < 0.5 && game.player.grounded) device.held.add('jump');
    }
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

  /** Downtown: the way out that is remembered, or else the nearest that has not been tried. It knows no more than the map shows. */
  let chosen: Exit | null = null;
  const choose = (): Exit | null => {
    const { escape, player } = game;
    if (!escape) return (chosen = null);
    if (chosen && escape.exits.includes(chosen) && (chosen.state !== 'done' || !chosen.way.pays)) return chosen;
    const { x, z } = player.position;
    const far = ({ way }: Exit) => Math.hypot(way.at[0] - x, way.at[1] - z);
    const open = escape.exits.filter((e) => e.state === 'shut' && escape.known(e.way) !== 'dead');
    return (chosen = open.find((e) => escape.known(e.way) === 'right') ?? open.sort((a, b) => far(a) - far(b))[0] ?? null);
  };
  /** Up the stairs to the train, step by step. */
  const climb: Vector3[] = [new Vector3(STEPS.x0 - 2, 0, STEPS.z), new Vector3(STEPS.x1 + 1, PLATFORM.top, STEPS.z), new Vector3(STEPS.x1 + 1, PLATFORM.top, -5.9), new Vector3(138, PLATFORM.top, -5.9), new Vector3(124, PLATFORM.top, -5.9)];
  let rung = 0;

  const act = (dt: number): void => {
    const { day, run, player, grab } = game;
    if (!day) return;
    const gravity = game.tree === 'gravity';
    const exit = choose();
    // Not on the stairs, and not up there either.
    if (player.position.y < 2 && Vector3.Distance(player.position, climb[0]) > 5) rung = 0;
    const away = game.escape?.where.away;
    const upstairs = exit !== null && !exit.way.pays && away?.by === 'train';
    const through = exit !== null && !exit.way.pays && away?.by === 'foot' ? Vector3.FromArray(away.mark) : null;
    device.held.clear();
    device.look.x = device.look.y = 0;
    if (day.phase === 'pick' || day.phase === 'tier' || day.phase === 'tree') {
      device.move.x = device.move.y = 0;
      if (Math.random() < 0.05) device.held.add('confirm');
      return;
    }
    if (day.phase !== 'play' || day.settled) return;

    const p = player.position;
    const boss = day.boss instanceof Warden || day.boss instanceof Boss ? day.boss : null;
    if (boss instanceof Warden && boss.broken && finish(boss)) return;
    const enemies: Entity[] = [...game.director.list].filter((e) => e.alive && !e.held);
    if (boss instanceof Warden) enemies.push(boss);
    if (gravity && game.tier > 1 && Math.random() < 0.004 && enemies.some((e) => Vector3.Distance(e.position, p) < 6)) device.held.add('ability2');
    if (gravity && game.tier > 3 && Math.random() < 0.004 && enemies.length > 2) device.held.add('ability4');
    const near = enemies.filter((e) => Vector3.Distance(e.position, p) < 18 && clear(e.center));
    near.sort((a, b) => Vector3.Distance(a.position, p) - Vector3.Distance(b.position, p));
    const lock = (exit?.locks ?? run?.gate?.locks)?.find((l) => l.alive && Vector3.Distance(l.position, p) < 26 && clear(l.position));
    if (Math.random() < dodge && (near.length > 0 || game.telegraphs.count > 0)) device.held.add('dodge');

    // Whoever stands in front of the stairs has to go first.
    const crowded = upstairs && p.y < 2.2 && enemies.some((e) => Vector3.Distance(e.position, p) < 6 && clear(e.center));
    // Nothing keeps anyone here once it is open.
    if (through && exit?.state === 'done') {
      steer(through, dt);
      if (Math.hypot(through.x - p.x, through.z - p.z) < 5 && clear(through)) push(through.subtract(p));
      else walk(through, dt);
      return;
    }
    if (upstairs && !crowded && (exit.state !== 'shut' || rung < 3)) {
      // Nothing to lose and everything in the way.
      if (Math.random() < 0.05 && enemies.some((e) => Vector3.Distance(e.position, p) < 5)) device.held.add('ability2');
      const to = climb[rung];
      const close = Math.hypot(to.x - p.x, to.z - p.z);
      if (close < (rung === 0 ? 1.4 : 0.9) && rung < climb.length - 1) rung++;
      if (rung === 0 && close > 6) {
        steer(to.add(new Vector3(0, 1.5, 0)), dt);
        walk(to, dt);
      } else if (close > 0.5) {
        steer(new Vector3(to.x, p.y + 0.5, to.z).add(new Vector3(0, 0, 0)), dt);
        push(to.subtract(p));
      } else device.move.x = device.move.y = 0;
      return;
    }

    // Fists work everywhere.
    if (game.suppressed && game.tree !== 'time') {
      // Nothing works in here: get out.
      const from = enemies.filter((e) => e.type === 'suppressor' || e === boss).sort((a, b) => Vector3.Distance(a.position, p) - Vector3.Distance(b.position, p))[0];
      if (from) {
        const { startZ, gateZ } = run?.segment ?? { startZ: -Infinity, gateZ: Infinity };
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

    if (!gravity) {
      const main = boss instanceof Controller && !boss.open ? near.find((e) => boss.links.includes(e as never)) : near.find((e) => e === boss);
      const close = near.filter((e) => Vector3.Distance(e.position, p) < 11).length;
      const target: Entity | undefined = (close < 3 ? main : near[0]) ?? (lock && close < 3 ? lock : near[0]) ?? lock;
      if (target) (game.tree === 'time' ? strike : blaze)(target, close);
      else {
        steer(goal().add(new Vector3(0, 1.5, 0)), dt);
        walk(goal(), dt);
      }
      return;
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

    /** In close, and at it; slow when there are many, still when there are too many. */
    function strike(target: Entity, close: number): void {
      const far = Vector3.Distance(target.center, p);
      if (steer(target.center, dt) < 0.4 && far < 10) device.held.add('grab');
      if (far > 7) walk(target.kind === 'enemy' ? target.position : goal(), dt);
      else {
        device.move.x = device.move.y = 0;
        weave();
      }
      if (game.tier > 1 && (close > 2 || player.health < 50) && (game.tempo.active || game.tempo.ready > 0.5)) device.held.add('ability2');
      if (game.tier > 2 && close > 0 && Math.random() < 0.01) device.held.add('jump').add('ability3');
      if (game.tier > 3 && close > 3 && !game.stop.active && Math.random() < 0.05) device.held.add('ability4');
    }

    /** From a distance, one element after another. */
    function blaze(target: Entity, close: number): void {
      if (steer(target.center, dt) < 0.09) device.held.add('grab');
      walk(target.kind === 'enemy' ? null : goal(), dt);
      weave();
      if (Math.random() < 0.006) device.held.add('turn');
      if (game.tier > 1 && target.kind === 'enemy' && Math.random() < 0.05) device.held.add('ability2');
      if (game.tier > 2 && close > 2 && Math.random() < 0.01) device.held.add('jump').add('ability3');
      if (game.tier > 3 && close > 2 && Math.random() < 0.02) device.held.add('ability4');
    }

    /** What ends the Warden depends on the powers. */
    function finish(warden: Warden): boolean {
      if (!gravity) {
        const far = Vector3.Distance(warden.position, player.position);
        steer(warden.center, dt);
        walk(far > (game.tree === 'time' ? 7 : 16) || !clear(warden.center) ? warden.position : null, dt);
        if (game.tree === 'time') {
          if (game.tempo.active || game.tempo.ready > 0.6) device.held.add('ability2');
          if (game.tempo.active) device.held.add('grab');
          return true;
        }
        const wants = game.ground.wet(warden) ? 'storm' : 'water';
        if (game.attunement.now !== wants) {
          if (Math.random() < 0.2) device.held.add('turn');
        } else device.held.add('grab');
        return true;
      }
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
      const t = day?.time ?? 0;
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
      if (exit) {
        if (upstairs) return p.y < 2.2 ? climb[0] : climb[4];
        const next = exit.locks.find((l) => l.alive) ?? exit.locks[0];
        const [x, , z, yaw] = exit.way.locks[exit.locks.indexOf(next)];
        const d = [9, 7, 5, 3].find((n) => game.flow.isWalkable(new Vector3(x + Math.sin(yaw) * n, 0, z + Math.cos(yaw) * n))) ?? 3;
        return new Vector3(x + Math.sin(yaw) * d, 0, z + Math.cos(yaw) * d);
      }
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

  let still = 0;
  /** How much longer to go to one side, and to which. */
  let aside = 0;
  let side = 1;
  const last = new Vector3();
  return (dt = 1 / 60): void => {
    act(dt);
    // Up against something: over it, or round it.
    if (game.escape) {
      const wants = Math.hypot(device.move.x, device.move.y) > 0.3;
      still = wants && Vector3.Distance(last, game.player.position) < dt * 0.8 ? still + dt : Math.max(0, still - dt * 0.5);
      last.copyFrom(game.player.position);
      if (still > 0.4 && aside <= 0) {
        side = -side;
        aside = 0.5;
        still = 0;
      }
      aside -= dt;
      if (aside > 0) {
        device.held.add('jump');
        [device.move.x, device.move.y] = [device.move.y * side, device.move.x * -side];
      }
    }
    const way = game.run?.phase === 'play' ? offTrack() : 0;
    if (!way) return;
    device.move.x = way * Math.cos(game.camera.yaw);
    device.move.y = way * Math.sin(game.camera.yaw);
  };
}

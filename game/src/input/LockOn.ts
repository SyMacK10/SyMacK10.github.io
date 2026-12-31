import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { findNearestToReticle } from '../abilities/targeting';
import { clamp, damp, wrapAngle } from '../core/math';
import { PROPS } from '../data';
import type { Entity } from '../entities/Entity';
import type { Game } from '../Game';
import { Layer } from '../physics/PhysicsWorld';
import type { Axis2 } from './InputManager';

const RANGE = 48;
/** How far from the reticle a target may be, in radians: at first, and when the last one is gone. */
const REACH = 0.5;
const NEXT_REACH = 0.8;
/** Behind cover for this long, a target is lost. */
const LOST_AFTER = 1.2;
const TURN = 11;
const FASTEST = 9;
/** Turning the view this much in a moment moves on to the next target on that side. */
const FLICK = 0.2;
const FLICK_MEMORY = 7;
const FLICK_PAUSE = 0.35;
const SIDEWAYS = 1.4;

/** Keeps the view on one enemy or lock until it is gone, let go, or flicked away from. */
export class LockOn {
  target: Entity | null = null;
  private unseen = 0;
  private flick = 0;
  private pause = 0;

  constructor(private readonly game: Game) {}

  toggle(): void {
    this.set(this.target ? null : this.find(REACH));
  }

  clear(): void {
    this.set(null);
  }

  /** Turns what the player asks for into what the view does. */
  steer(look: Axis2, dt: number): Axis2 {
    const { target } = this;
    if (!target) return look;
    if (!valid(target)) {
      // A fight goes on with whoever is next; a broken lock ends it.
      this.set(target.kind === 'enemy' ? this.find(NEXT_REACH, true) : null);
      return this.target ? this.steer(look, dt) : look;
    }
    const { camera, physics } = this.game;
    const { center } = target.getBox();
    this.unseen = physics.raycast(camera.position, center, Layer.World) ? this.unseen + dt : 0;
    if (this.unseen > LOST_AFTER || this.distance(target) > RANGE) {
      this.set(null);
      return look;
    }
    this.pause -= dt;
    this.flick = this.flick * Math.exp(-FLICK_MEMORY * dt) + look.x;
    if (Math.abs(this.flick) > FLICK && this.pause <= 0) {
      const next = this.beside(Math.sign(this.flick));
      this.flick = 0;
      this.pause = FLICK_PAUSE;
      if (next) this.set(next);
    }
    const { yaw, pitch } = this.towards(this.target ?? target);
    const k = damp(TURN, dt);
    const cap = FASTEST * dt;
    return { x: clamp(yaw * k, -cap, cap), y: clamp(pitch * k, -cap, cap) };
  }

  private set(target: Entity | null): void {
    this.target = target;
    this.unseen = this.flick = 0;
  }

  private distance(e: Entity): number {
    const p = this.game.player.position;
    return Math.hypot(e.position.x - p.x, e.position.y - p.y, e.position.z - p.z);
  }

  private towards(e: Entity): { yaw: number; pitch: number } {
    const { camera } = this.game;
    const to: Vector3 = e.getBox().center.subtract(camera.position);
    return {
      yaw: wrapAngle(Math.atan2(to.x, to.z) - camera.yaw),
      pitch: Math.atan2(to.y, Math.hypot(to.x, to.z)) - camera.pitch,
    };
  }

  private candidates(enemiesOnly = false): Entity[] {
    return [...this.game.entities.all].filter((e) => valid(e) && (!enemiesOnly || e.kind === 'enemy'));
  }

  private find(cone: number, enemiesOnly = false): Entity | null {
    const { camera, player, physics } = this.game;
    const query = { origin: camera.position, direction: camera.forward, player: player.position, range: RANGE, cone };
    return findNearestToReticle(this.candidates(enemiesOnly), query, physics)?.entity ?? null;
  }

  /** The nearest visible one to the left or right of the current target. */
  private beside(side: number): Entity | null {
    const { camera, physics } = this.game;
    const found = this.candidates()
      .filter((e) => e !== this.target && this.distance(e) < RANGE)
      .map((e) => ({ e, turn: this.towards(e).yaw * side }))
      .filter(({ turn }) => turn > 0.02 && turn < SIDEWAYS)
      .sort((a, b) => a.turn - b.turn);
    return found.find(({ e }) => !physics.raycast(camera.position, e.getBox().center, Layer.World))?.e ?? null;
  }
}

/** Worth locking on to: anyone who fights, and whatever is made to be hit. */
function valid(e: Entity): boolean {
  return e.alive && !e.disposed && !e.held && (e.kind === 'enemy' || PROPS[e.type]?.armoured === true);
}

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { angleToBox } from '../core/math';
import type { Entity } from '../entities/Entity';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';

/** Where the reticle points when it is over nothing. */
const OPEN_AIM_DISTANCE = 45;
const AIMABLE = Layer.World | Layer.Post | Layer.Prop | Layer.Enemy | Layer.Guard | Layer.Giant;

export interface Aimer {
  camera: { position: Vector3; forward: Vector3 };
  player: { position: Vector3 };
  physics: PhysicsWorld;
}

/** World point under the reticle, ignoring whatever is between the camera and the player. */
export function aimPoint({ camera, player, physics }: Aimer, from: Vector3, ignore?: Entity): Vector3 {
  const depth = Math.max(0, Vector3.Dot(player.position.subtract(camera.position), camera.forward));
  const start = camera.position.add(camera.forward.scale(depth));
  const far = start.add(camera.forward.scale(OPEN_AIM_DISTANCE));
  const point = physics.raycast(start, far, AIMABLE, ignore?.body)?.point ?? far;
  // Something closer than the body itself would send the throw backwards; fire straight instead.
  const ahead = Vector3.Dot(point.subtract(from), camera.forward);
  return ahead > 0.5 ? point : from.add(camera.forward.scale(OPEN_AIM_DISTANCE));
}

export interface AimQuery {
  origin: Vector3;
  direction: Vector3;
  /** Range is measured from the player, not the camera. */
  player: Vector3;
  range: number;
  cone: number;
}

export interface AimHit {
  entity: Entity;
  /** Radians between the reticle and the edge of the body. */
  angle: number;
}

/** The visible body nearest the reticle, at any height. */
export function findNearestToReticle(
  candidates: Iterable<Entity>,
  q: AimQuery,
  physics: PhysicsWorld,
): AimHit | null {
  const found: (AimHit & { distance: number })[] = [];
  const { origin, direction, player } = q;
  for (const entity of candidates) {
    const p = entity.position;
    const dx = p.x - player.x;
    const dy = p.y - player.y;
    const dz = p.z - player.z;
    if (dx * dx + dy * dy + dz * dz > q.range * q.range) continue;
    // Ignore anything behind the player, between them and the camera.
    if (dx * direction.x + dy * direction.y + dz * direction.z < 0) continue;
    const { angle, distance } = angleToBox(origin, direction, entity.getBox());
    if (angle <= q.cone) found.push({ entity, angle, distance });
  }
  found.sort((a, b) => a.angle - b.angle || a.distance - b.distance);
  return found.find((hit) => !physics.raycast(origin, hit.entity.getBox().center, Layer.World)) ?? null;
}

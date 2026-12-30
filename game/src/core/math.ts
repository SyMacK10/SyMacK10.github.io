import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const clamp01 = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Frame-rate independent blend factor for exponential smoothing. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (Math.PI * 2);
  return (t < 0 ? t + Math.PI * 2 : t) - Math.PI;
}

/** Yaw 0 looks down +Z; positive pitch looks up. */
export function directionFromAngles(yaw: number, pitch: number, out = new Vector3()): Vector3 {
  const c = Math.cos(pitch);
  return out.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c);
}

export function vec3(v: readonly number[]): Vector3 {
  if (v.length !== 3) throw new Error(`Expected 3 numbers, got ${v.length}`);
  return new Vector3(v[0], v[1], v[2]);
}

export interface OrientedBox {
  center: Vector3;
  rotation: Quaternion;
  half: Vector3;
}

const conj = new Quaternion();
const lo = new Vector3();
const ld = new Vector3();

function toLocal(origin: Vector3, dir: Vector3, box: OrientedBox): void {
  const q = box.rotation;
  conj.set(-q.x, -q.y, -q.z, q.w);
  origin.subtractToRef(box.center, lo);
  lo.applyRotationQuaternionToRef(conj, lo);
  dir.applyRotationQuaternionToRef(conj, ld);
}

function slab(o: number, d: number, h: number, range: { min: number; max: number }): boolean {
  if (Math.abs(d) < 1e-9) return Math.abs(o) <= h;
  let t0 = (-h - o) / d;
  let t1 = (h - o) / d;
  if (t0 > t1) [t0, t1] = [t1, t0];
  range.min = Math.max(range.min, t0);
  range.max = Math.min(range.max, t1);
  return range.min <= range.max;
}

/** Entry and exit distances of an infinite line through the box, or null if it misses. */
export function lineBox(
  origin: Vector3,
  dir: Vector3,
  box: OrientedBox,
  grow = 0,
): { min: number; max: number } | null {
  toLocal(origin, dir, box);
  const range = { min: -Infinity, max: Infinity };
  return slab(lo.x, ld.x, box.half.x + grow, range) &&
    slab(lo.y, ld.y, box.half.y + grow, range) &&
    slab(lo.z, ld.z, box.half.z + grow, range)
    ? range
    : null;
}

/** Distance along the ray to the box, 0 if the origin is inside, or null if it misses. */
export function rayBox(origin: Vector3, dir: Vector3, box: OrientedBox, grow = 0): number | null {
  const hit = lineBox(origin, dir, box, grow);
  return hit && hit.max >= 0 ? Math.max(0, hit.min) : null;
}

/**
 * Angle in radians between a ray and the nearest point of a box: 0 when the ray hits it.
 * Uses the real box, so long bodies are not over-selected by a bounding sphere.
 */
export function angleToBox(origin: Vector3, dir: Vector3, box: OrientedBox): { angle: number; distance: number } {
  const hit = rayBox(origin, dir, box);
  if (hit !== null) return { angle: 0, distance: hit };
  // Alternate projections between the ray and the box; both are convex, so this converges.
  // `lo`/`ld` were filled in by rayBox.
  const h = box.half;
  let qx = 0;
  let qy = 0;
  let qz = 0;
  let t = 0;
  let gap = 0;
  for (let i = 0; i < 10; i++) {
    t = Math.max(0, (qx - lo.x) * ld.x + (qy - lo.y) * ld.y + (qz - lo.z) * ld.z);
    const px = lo.x + ld.x * t;
    const py = lo.y + ld.y * t;
    const pz = lo.z + ld.z * t;
    qx = clamp(px, -h.x, h.x);
    qy = clamp(py, -h.y, h.y);
    qz = clamp(pz, -h.z, h.z);
    gap = Math.hypot(px - qx, py - qy, pz - qz);
  }
  return { angle: Math.atan2(gap, t), distance: Math.hypot(qx - lo.x, qy - lo.y, qz - lo.z) };
}

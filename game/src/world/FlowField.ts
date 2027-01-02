import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp, lineBox, type OrientedBox } from '../core/math';

const DOWN = new Vector3(0, -1, 0);
const PROBE_Y = 100;
const BLOCKED = -1000;
/** Largest height change an enemy can walk across between neighbouring cells. */
const MAX_STEP = 0.65;
const UNREACHED = 0xffff;

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/**
 * One path search shared by every enemy: distances spread outwards from the player over a
 * 1 m grid, and each enemy walks downhill. Cost does not grow with the number of enemies.
 */
export class FlowField {
  private readonly width: number;
  private readonly depth: number;
  private readonly heights: Float32Array;
  private readonly distance: Uint16Array;
  private readonly occupied: Uint8Array;
  private readonly queue: Int32Array;

  constructor(
    solids: readonly OrientedBox[],
    private readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    agentRadius: number,
    agentHeight: number,
  ) {
    this.width = Math.round(bounds.maxX - bounds.minX);
    this.depth = Math.round(bounds.maxZ - bounds.minZ);
    const n = this.width * this.depth;
    this.heights = new Float32Array(n);
    this.distance = new Uint16Array(n).fill(UNREACHED);
    this.occupied = new Uint8Array(n);
    this.queue = new Int32Array(n);

    const near = this.bucket(solids, agentRadius);
    for (let i = 0; i < n; i++) {
      const { x, z } = this.cellCenter(i);
      const surface = (px: number, pz: number) => standingHeight(near[i], px, pz, agentHeight);
      const h = surface(x, z);
      let clear = h > BLOCKED;
      for (const [dx, dz] of NEIGHBOURS) {
        if (!clear) break;
        const side = surface(x + dx * agentRadius, z + dz * agentRadius);
        clear = side > BLOCKED && Math.abs(side - h) <= MAX_STEP;
      }
      this.heights[i] = clear ? h : BLOCKED;
    }
  }

  /** Mark cells covered by bodies too heavy for enemies to push aside. */
  setObstacles(boxes: readonly OrientedBox[], agentRadius: number): void {
    this.occupied.fill(0);
    const probe = new Vector3();
    for (const box of boxes) {
      const reach = box.half.length() + agentRadius;
      const x0 = this.toCol(box.center.x - reach);
      const x1 = this.toCol(box.center.x + reach);
      const z0 = this.toRow(box.center.z - reach);
      const z1 = this.toRow(box.center.z + reach);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const i = cz * this.width + cx;
          const { x, z } = this.cellCenter(i);
          const hit = lineBox(probe.set(x, PROBE_Y, z), DOWN, box, agentRadius);
          if (!hit) continue;
          const h = this.heights[i];
          if (PROBE_Y - hit.min > h + 0.3 && PROBE_Y - hit.max < h + 1.8) this.occupied[i] = 1;
        }
      }
    }
  }

  /** Nobody farther than `reach` steps away needs to know the way. */
  compute(target: Vector3, reach = Infinity): void {
    this.distance.fill(UNREACHED);
    const start = this.nearestFree(target);
    if (start < 0) return;
    this.distance[start] = 0;
    this.queue[0] = start;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const i = this.queue[head];
      if (this.distance[i] >= reach) break;
      for (let k = 0; k < 4; k++) {
        const j = this.step(i, NEIGHBOURS[k][0], NEIGHBOURS[k][1]);
        if (j < 0 || this.distance[j] !== UNREACHED) continue;
        this.distance[j] = this.distance[i] + 1;
        this.queue[tail++] = j;
      }
    }
  }

  /** Horizontal unit direction towards the player, or null if there is no route. */
  direction(from: Vector3, out: Vector3): Vector3 | null {
    const here = this.nearestFree(from);
    if (here < 0 || this.distance[here] === UNREACHED) return null;
    let best = here;
    let bestCost = this.distance[here];
    for (const [dx, dz] of NEIGHBOURS) {
      const j = this.step(here, dx, dz);
      if (j < 0) continue;
      if (dx !== 0 && dz !== 0 && (this.step(here, dx, 0) < 0 || this.step(here, 0, dz) < 0)) continue;
      if (this.distance[j] < bestCost) {
        bestCost = this.distance[j];
        best = j;
      }
    }
    const goal = this.cellCenter(best);
    out.set(goal.x - from.x, 0, goal.z - from.z);
    const length = out.length();
    return length < 0.05 ? null : out.scaleInPlace(1 / length);
  }

  /** Floor height near a point, or null where nothing can stand. */
  floorAt(p: Vector3): number | null {
    const i = this.nearestFree(p);
    return i < 0 ? null : this.heights[i];
  }

  /** Floor positions with standing room, for spawning. */
  freeCells(): Vector3[] {
    const cells: Vector3[] = [];
    for (let i = 0; i < this.heights.length; i++) {
      if (!this.isFree(i)) continue;
      const { x, z } = this.cellCenter(i);
      cells.push(new Vector3(x, this.heights[i], z));
    }
    return cells;
  }

  isWalkable(position: Vector3): boolean {
    return this.isFree(this.indexAt(position));
  }

  private isFree(i: number): boolean {
    return this.heights[i] > BLOCKED && this.occupied[i] === 0;
  }

  /** Neighbour index if it can be walked to, else -1. */
  private step(i: number, dx: number, dz: number): number {
    const x = (i % this.width) + dx;
    const z = Math.floor(i / this.width) + dz;
    if (x < 0 || z < 0 || x >= this.width || z >= this.depth) return -1;
    const j = z * this.width + x;
    return this.isFree(j) && Math.abs(this.heights[j] - this.heights[i]) <= MAX_STEP ? j : -1;
  }

  /** Closest free cell, so bodies against walls or on top of props still have a place in the field. */
  private nearestFree(p: Vector3): number {
    const cx = this.toCol(p.x);
    const cz = this.toRow(p.z);
    for (let r = 0; r <= 5; r++) {
      let best = -1;
      let bestDistance = Infinity;
      for (let z = Math.max(0, cz - r); z <= Math.min(this.depth - 1, cz + r); z++) {
        for (let x = Math.max(0, cx - r); x <= Math.min(this.width - 1, cx + r); x++) {
          if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) !== r) continue;
          const i = z * this.width + x;
          if (!this.isFree(i)) continue;
          const c = this.cellCenter(i);
          // Prefer the same level: standing under a ledge is not the same place as on it.
          const d = Math.hypot(c.x - p.x, c.z - p.z) + Math.max(0, Math.abs(this.heights[i] - p.y) - 1.2) * 2;
          if (d < bestDistance) {
            bestDistance = d;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  private indexAt(p: Vector3): number {
    return this.toRow(p.z) * this.width + this.toCol(p.x);
  }

  private toCol(x: number): number {
    return clamp(Math.floor(x - this.bounds.minX), 0, this.width - 1);
  }

  private toRow(z: number): number {
    return clamp(Math.floor(z - this.bounds.minZ), 0, this.depth - 1);
  }

  private cellCenter(i: number): { x: number; z: number } {
    return { x: (i % this.width) + 0.5 + this.bounds.minX, z: Math.floor(i / this.width) + 0.5 + this.bounds.minZ };
  }

  /** For each cell, only the solids that can matter there. */
  private bucket(solids: readonly OrientedBox[], margin: number): OrientedBox[][] {
    const cells: OrientedBox[][] = Array.from({ length: this.width * this.depth }, () => []);
    for (const box of solids) {
      const flat = Math.abs(box.rotation.x) + Math.abs(box.rotation.y) + Math.abs(box.rotation.z) < 1e-6;
      const reach = box.half.length();
      const rx = (flat ? box.half.x : reach) + margin + 1;
      const rz = (flat ? box.half.z : reach) + margin + 1;
      for (let z = this.toRow(box.center.z - rz); z <= this.toRow(box.center.z + rz); z++) {
        for (let x = this.toCol(box.center.x - rx); x <= this.toCol(box.center.x + rx); x++) {
          cells[z * this.width + x].push(box);
        }
      }
    }
    return cells;
  }
}

/** Lowest floor at (x, z) with `clearance` above it, or BLOCKED. */
function standingHeight(solids: readonly OrientedBox[], x: number, z: number, clearance: number): number {
  const origin = new Vector3(x, PROBE_Y, z);
  const spans: { top: number; bottom: number }[] = [];
  for (const box of solids) {
    const hit = lineBox(origin, DOWN, box);
    if (hit) spans.push({ top: PROBE_Y - hit.min, bottom: PROBE_Y - hit.max });
  }
  spans.sort((a, b) => a.bottom - b.bottom);
  let floor = BLOCKED;
  for (const span of spans) {
    if (floor > BLOCKED && span.bottom - floor >= clearance) return floor;
    floor = Math.max(floor, span.top);
  }
  return BLOCKED; // Only the ceiling is left above: not a place to stand.
}

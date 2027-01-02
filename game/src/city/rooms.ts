import type { BoxDef } from '../world/LevelDef';
import { Ground, type Kind } from './ground';
import type { Block } from './loop';

/** A piece of floor with no walls inside it. Where two overlap, the later one counts. */
export interface Room {
  at: Block;
  floor: number;
  color: string;
  kind: Kind;
}
/** A lamp on the ceiling, and how bright. */
export type Lamp = readonly [x: number, y: number, z: number, strength: number, color?: 'cold' | 'warm' | 'red'];

const HUES = { cold: [0.86, 1, 0.97], warm: [1.12, 0.9, 0.62], red: [1.2, 0.24, 0.16] } as const;
/** A lamp is half as bright at this distance as right below it. */
const HALF_WAY = 3.6;
/** How much a lamp of strength 1 adds right below it. */
const BRIGHT = 2.6;
/** Tiles end here, and bare concrete begins. */
const TILED = 2.6;

/** Rooms and passages cut out of solid ground. */
export class Rooms {
  private readonly xs: number[];
  private readonly zs: number[];
  private readonly cells: (Room | null)[];

  constructor(
    private readonly rooms: readonly Room[],
    private readonly height: number,
  ) {
    const unique = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);
    this.xs = unique(rooms.flatMap(({ at }) => [at[0], at[2]]));
    this.zs = unique(rooms.flatMap(({ at }) => [at[1], at[3]]));
    this.cells = [];
    for (let k = 0; k + 1 < this.zs.length; k++) for (let i = 0; i + 1 < this.xs.length; i++) this.cells.push(this.find((this.xs[i] + this.xs[i + 1]) / 2, (this.zs[k] + this.zs[k + 1]) / 2));
  }

  private find(x: number, z: number): Room | null {
    let found: Room | null = null;
    for (const room of this.rooms) if (x > room.at[0] && x < room.at[2] && z > room.at[1] && z < room.at[3]) found = room;
    return found;
  }

  private cell(i: number, k: number): Room | null {
    return i < 0 || k < 0 || i + 1 >= this.xs.length || k + 1 >= this.zs.length ? null : this.cells[k * (this.xs.length - 1) + i];
  }

  /** What is solid within `play`, in as few pieces as possible. */
  solids({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }): { floors: BoxDef[]; walls: Block[] } {
    const floors: BoxDef[] = [];
    const walls: Block[] = [];
    const xs = [...new Set([minX, ...this.xs.filter((x) => x > minX && x < maxX), maxX])];
    const zs = [...new Set([minZ, ...this.zs.filter((z) => z > minZ && z < maxZ), maxZ])];
    // Strips along x that are alike all the way, then those that follow on one another.
    const open = new Map<string, { at: [number, number, number, number]; floor: number | null }>();
    const close = (strip: { at: [number, number, number, number]; floor: number | null }) => {
      const [a, b, c, d] = strip.at;
      if (strip.floor === null) walls.push([a, b, c, d]);
      else floors.push({ pos: [(a + c) / 2, strip.floor - 1, (b + d) / 2], size: [c - a, 2, d - b], color: '' });
    };
    for (let k = 0; k + 1 < zs.length; k++) {
      const row = new Set<string>();
      for (let i = 0; i + 1 < xs.length; ) {
        const level = (n: number) => this.find((xs[n] + xs[n + 1]) / 2, (zs[k] + zs[k + 1]) / 2)?.floor ?? null;
        const floor = level(i);
        let j = i + 1;
        while (j + 1 < xs.length && level(j) === floor) j++;
        const key = `${xs[i]} ${xs[j]} ${floor}`;
        row.add(key);
        const above = open.get(key);
        if (above) above.at[3] = zs[k + 1];
        else open.set(key, { at: [xs[i], zs[k], xs[j], zs[k + 1]], floor });
        i = j;
      }
      for (const [key, strip] of open) {
        if (row.has(key)) continue;
        close(strip);
        open.delete(key);
      }
    }
    open.forEach(close);
    return { floors, walls };
  }

  /** Floors, walls and ceilings, with the light of the lamps on them. */
  draw(lamps: readonly Lamp[], dark: number, colors: { tile: string; bare: string; ceiling: string }): Ground {
    const near = new Map<string, Lamp[]>();
    const AREA = 12;
    for (const lamp of lamps) {
      const [cx, cz] = [Math.floor(lamp[0] / AREA), Math.floor(lamp[2] / AREA)];
      for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
        const key = `${cx + i} ${cz + k}`;
        const list = near.get(key);
        if (list) list.push(lamp);
        else near.set(key, [lamp]);
      }
    }
    const ground = new Ground(([x, y, z], [nx, ny, nz]) => {
      const sum = [dark, dark * 1.05, dark * 1.08];
      for (const [lx, ly, lz, strength, hue = 'cold'] of near.get(`${Math.floor(x / AREA)} ${Math.floor(z / AREA)}`) ?? []) {
        const [dx, dy, dz] = [lx - x, ly - y, lz - z];
        const d = Math.hypot(dx, dy, dz) || 0.01;
        if (d > AREA * 2) continue;
        // Some of it comes back from everything around.
        const facing = 0.14 + 0.86 * Math.max(0, (dx * nx + dy * ny + dz * nz) / d);
        const fall = (BRIGHT * strength * facing * (1 - d / (AREA * 2)) ** 2) / (1 + (d / HALF_WAY) ** 2);
        HUES[hue].forEach((c, i) => (sum[i] += c * fall));
      }
      return sum;
    });
    const wall = (x0: number, z0: number, x1: number, z1: number, low: number) => {
      const line = Math.min(this.height, Math.max(low, TILED));
      if (line > low) ground.upright(x0, z0, x1, z1, low, line, colors.tile, 'tile');
      ground.upright(x0, z0, x1, z1, line, this.height, colors.bare, 'wall');
    };
    const { xs, zs } = this;
    for (let k = 0; k + 1 < zs.length; k++) {
      for (let i = 0; i + 1 < xs.length; i++) {
        const room = this.cell(i, k);
        if (!room) continue;
        const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[k], zs[k + 1]];
        ground.flat(x0, z0, x1, z1, room.floor, room.color, room.kind).ceiling(x0, z0, x1, z1, this.height, colors.ceiling, 'wall');
        // Each side as seen from in here, with the first corner on the left.
        for (const [next, a, b, c, d] of [
          [this.cell(i, k + 1), x0, z1, x1, z1],
          [this.cell(i, k - 1), x1, z0, x0, z0],
          [this.cell(i + 1, k), x1, z1, x1, z0],
          [this.cell(i - 1, k), x0, z0, x0, z1],
        ] as const) {
          if (!next) wall(a, b, c, d, room.floor);
          else if (next.floor > room.floor) ground.upright(a, b, c, d, room.floor, next.floor, colors.bare, 'wall');
        }
      }
    }
    return ground;
  }
}

/** Evenly spaced from one end to the other, both included. */
export const along = (from: number, to: number, every: number): number[] => Array.from({ length: Math.round((to - from) / every) + 1 }, (_, i) => from + (i * (to - from)) / Math.max(1, Math.round((to - from) / every)));

export const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): BoxDef => ({
  pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  size: [x1 - x0, y1 - y0, z1 - z0],
  color: '',
});

import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { seeded } from '../core/random';
import { crossings, ends, STREETS, type Grid } from './streets';

/** What a piece of ground is, for the shader: kept where a colour's transparency would be. From `water` on, only where there is some. */
const KIND = { road: 0, paint: 0.5, walk: 1, water: 2, tile: 3, wall: 4, gravel: 5 };
export type Kind = keyof typeof KIND;

/** Metres from one corner to the next where light is worked out. */
const FINE = 2;

/** Surfaces of one place, all drawn as one. */
export class Ground {
  private readonly out = { positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] };

  /** `light`: how much falls on a point that faces some way, where lamps are all the light there is. */
  constructor(private readonly light?: (at: number[], normal: number[]) => number[]) {}

  /** Corners go round clockwise, seen from the side that shows. */
  piece(corners: number[][], normal: number[], hex: string, kind: Kind): this {
    const { positions, normals, colors, indices } = this.out;
    const start = positions.length / 3;
    const c = Color3.FromHexString(hex).toLinearSpace();
    for (const p of corners) {
      const [r, g, b] = this.light?.(p, normal) ?? [1, 1, 1];
      positions.push(...p);
      normals.push(...normal);
      colors.push(c.r * r, c.g * g, c.b * b, KIND[kind]);
    }
    for (let i = 2; i < corners.length; i++) indices.push(start, start + i, start + i - 1);
    return this;
  }

  flat(x0: number, z0: number, x1: number, z1: number, y: number, hex: string, kind: Kind): this {
    for (const [a, b] of this.cuts(x0, x1)) for (const [c, d] of this.cuts(z0, z1)) this.piece([[a, y, c], [a, y, d], [b, y, d], [b, y, c]], [0, 1, 0], hex, kind);
    return this;
  }

  /** The same seen from below. */
  ceiling(x0: number, z0: number, x1: number, z1: number, y: number, hex: string, kind: Kind): this {
    for (const [a, b] of this.cuts(x0, x1)) for (const [c, d] of this.cuts(z0, z1)) this.piece([[a, y, c], [b, y, c], [b, y, d], [a, y, d]], [0, -1, 0], hex, kind);
    return this;
  }

  /** Light only changes from corner to corner, so there have to be enough of them. */
  private cuts(from: number, to: number): [number, number][] {
    if (!this.light) return [[from, to]];
    const at = [from];
    for (let v = (Math.floor(from / FINE) + 1) * FINE; v < to - 0.01; v += FINE) if (v > from + 0.01) at.push(v);
    return at.map((v, i): [number, number] => [v, at[i + 1] ?? to]);
  }

  /** From the ground up between two points. It shows to whoever has the first on their left. */
  upright(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, hex: string, kind: Kind): this {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [dx, dz] = [(x1 - x0) / length, (z1 - z0) / length];
    const along = Math.abs(dx) > 0.5 ? x0 * dx : z0 * dz;
    for (const [p, q] of this.cuts(along, along + length)) {
      const [a, b] = [p - along, q - along];
      for (const [c, d] of this.cuts(y0, y1)) {
        this.piece([[x0 + dx * a, c, z0 + dz * a], [x0 + dx * a, d, z0 + dz * a], [x0 + dx * b, d, z0 + dz * b], [x0 + dx * b, c, z0 + dz * b]], [dz, 0, -dx], hex, kind);
      }
    }
    return this;
  }

  join(other: Ground): this {
    const { positions, normals, colors, indices } = this.out;
    const start = positions.length / 3;
    for (const v of other.out.positions) positions.push(v);
    for (const v of other.out.normals) normals.push(v);
    for (const v of other.out.colors) colors.push(v);
    for (const i of other.out.indices) indices.push(start + i);
    return this;
  }

  build(): VertexData {
    const { positions, normals, colors, indices } = this.out;
    const data = new VertexData();
    data.positions = Float32Array.from(positions);
    data.normals = Float32Array.from(normals);
    data.colors = Float32Array.from(colors);
    data.indices = Uint32Array.from(indices);
    return data;
  }
}

const ASPHALT = '#4a4c50';
const PATCH = '#3c3e42';
const WALK = '#8f8d88';
const CURB = '#a3a19b';
const WHITE = '#c9c9c4';
const YELLOW = '#c79a32';
const IRON = '#2c2c2e';
const WATER = '#1d2f2c';
const QUAY = '#7d776b';
/** Height of the river. */
export const RIVER = -5.2;
/** Paint lies this far above the asphalt, so that the two do not fight over a pixel. */
const LIFT = 0.008;

/** Roads, pavements and everything painted on them. */
export function layGround(grid: Grid): VertexData {
  const ground = new Ground();
  const { curbX, curbZ, curb, avenue, street } = STREETS;
  const { avenues, streets, river } = grid;
  const piece = ground.piece.bind(ground);
  const flat = ground.flat.bind(ground);
  const around = (x: number, z: number, r: number, hex: string, y = LIFT * 1.5) =>
    piece(Array.from({ length: 16 }, (_, i) => [x + Math.sin((i / 8) * Math.PI) * r, y, z + Math.cos((i / 8) * Math.PI) * r]), [0, 1, 0], hex, 'paint');

  const beyond = 15;
  const end = ends(grid);
  const [west, east, south, north] = [end.west - beyond, end.east + beyond, end.south - beyond, end.north + beyond];
  if (river) {
    const [low, high] = river;
    flat(west, south, east, low, 0, ASPHALT, 'road');
    flat(west, high, east, north, 0, ASPHALT, 'road');
    flat(west, low, east, high, RIVER, WATER, 'water');
    ground.upright(east, low, west, low, RIVER, curb, QUAY, 'wall').upright(west, high, east, high, RIVER, curb, QUAY, 'wall');
    for (const ax of avenues) {
      flat(ax - curbX, low, ax + curbX, high, 0, ASPHALT, 'road');
      for (const s of [-1, 1]) {
        const [x0, x1] = [ax + s * curbX, ax + s * avenue].sort((p, q) => p - q);
        flat(x0, low, x1, high, curb, WALK, 'walk');
        const x = ax + s * curbX;
        const [a, b] = s > 0 ? [high, low] : [low, high];
        piece([[x, 0, a], [x, curb, a], [x, curb, b], [x, 0, b]], [-s, 0, 0], CURB, 'walk');
      }
    }
  } else flat(west, south, east, north, 0, ASPHALT, 'road');

  // Pavement between the streets, from curb to curb.
  const e = 0.18;
  for (let i = 0; i <= avenues.length; i++) {
    for (let k = 0; k <= streets.length; k++) {
      const [x0, x1] = [i > 0 ? avenues[i - 1] + curbX : west, i < avenues.length ? avenues[i] - curbX : east];
      const [z0, z1] = [k > 0 ? streets[k - 1] + curbZ : south, k < streets.length ? streets[k] - curbZ : north];
      if (river && k === 1) {
        flat(x0, z0, x1, river[0], curb, WALK, 'walk');
        flat(x0, river[1], x1, z1, curb, WALK, 'walk');
      } else flat(x0, z0, x1, z1, curb, WALK, 'walk');
      // A granite edge, and its side.
      for (const [there, x, s] of [[i > 0, x0, 1], [i < avenues.length, x1, -1]] as const) {
        if (!there) continue;
        flat(Math.min(x, x + s * e), z0, Math.max(x, x + s * e), z1, curb + 0.004, CURB, 'walk');
        const [a, b] = s > 0 ? [z1, z0] : [z0, z1];
        piece([[x, 0, a], [x, curb, a], [x, curb, b], [x, 0, b]], [-s, 0, 0], CURB, 'walk');
      }
      for (const [there, z, s] of [[k > 0, z0, 1], [k < streets.length, z1, -1]] as const) {
        if (!there) continue;
        flat(x0, Math.min(z, z + s * e), x1, Math.max(z, z + s * e), curb + 0.004, CURB, 'walk');
        const [a, b] = s > 0 ? [x0, x1] : [x1, x0];
        piece([[a, 0, z], [a, curb, z], [b, curb, z], [b, 0, z]], [0, 0, -s], CURB, 'walk');
      }
    }
  }

  const mark = (x0: number, z0: number, x1: number, z1: number, hex = WHITE) =>
    flat(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), LIFT, hex, 'paint');
  const [stopZ, stopX] = [street + 0.9, avenue + 0.9];
  /** From one crossing to the next, and from the last one on for as long as there is road. */
  const stretch = (lines: readonly number[], i: number, way: number, stop: number, low: number, high: number): number => {
    const next = lines[i + way];
    return next === undefined ? (way > 0 ? high : low) : next - way * stop;
  };
  avenues.forEach((ax, i) => {
    streets.forEach((sz, k) => {
      for (const s of [-1, 1]) {
        const upTo = stretch(streets, k, s, stopZ, south, north);
        const long = Math.abs(upTo - sz);
        const first = k + s >= 0 && k + s < streets.length;
        // Between two crossings each does its own half of what runs all the way.
        const half = first ? long / 2 + stopZ / 2 : long;
        // The avenue: two lanes each way and one to park in.
        for (const x of [-0.16, 0.16]) mark(ax + x - 0.06, sz + s * stopZ, ax + x + 0.06, sz + s * half, YELLOW);
        for (const x of [-3.5, 3.5]) for (let z = stopZ + 1.5; z < half; z += 9) mark(ax + x - 0.06, sz + s * z, ax + x + 0.06, sz + s * (z + 3));
        for (const x of [-6.9, 6.9]) mark(ax + x - 0.05, sz + s * (stopZ + 9), ax + x + 0.05, sz + s * (first ? half : long));
        mark(ax + s * 0.4, sz - s * stopZ, ax + s * 6.9, sz - s * (stopZ + 0.45));
        // The side street: one lane each way.
        const along = Math.abs(stretch(avenues, i, s, stopX, west, east) - ax);
        const across = i + s >= 0 && i + s < avenues.length ? along / 2 + stopX / 2 : along;
        for (const z of [-0.14, 0.14]) mark(ax + s * stopX, sz + z - 0.05, ax + s * across, sz + z + 0.05, YELLOW);
        mark(ax - s * stopX, sz - s * 0.35, ax - s * (stopX + 0.45), sz - s * (curbZ - 1.3));
        // Zebra crossings on all four sides.
        for (let x = -curbX + 0.55; x < curbX; x += 1.12) mark(ax + x, sz + s * (curbZ + 0.9), ax + x + 0.5, sz + s * (street - 0.5));
        for (let z = -curbZ + 0.5; z < curbZ - 0.3; z += 1.1) mark(ax + s * (curbX + 0.9), sz + z, ax + s * (avenue - 0.6), sz + z + 0.5);
      }
    });
  });

  const random = seeded(12);
  const all = crossings(grid);
  for (let i = 0; i < 46 * all.length; i++) {
    const [ax, sz] = all[i % all.length];
    const along = (random() - 0.5) * 150;
    const across = (random() - 0.5) * 2;
    const long = 1.5 + random() * 7;
    const wide = 0.9 + random() * 1.6;
    if (i % 3) flat(ax + across * 7 - wide / 2, sz + along, ax + across * 7 + wide / 2, sz + along + long, LIFT * 0.5, PATCH, 'road');
    else flat(ax + along, sz + across * 4 - wide / 2, ax + along + long, sz + across * 4 + wide / 2, LIFT * 0.5, PATCH, 'road');
  }
  for (const [ax, sz] of all) for (const [x, z] of [[1.8, -20], [-5.2, -14], [5.3, 3.1], [-1.9, 17], [5.1, 29], [-5.3, 41], [-20, 2.4], [26, -2.7], [2, -43], [-5, -52], [1.8, 64]]) around(ax + x, sz + z, 0.36, IRON);

  return ground.build();
}

/** Noise that repeats without a seam: fine grain in red, soft blotches in green, cracks in blue. */
export function grainTexture(size = 512): Uint8Array {
  const random = seeded(99);
  const out = new Uint8Array(size * size * 4).fill(255);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const layer = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, () => random());
    return (x: number, y: number) => {
      const [fx, fy] = [(x / size) * cells, (y / size) * cells];
      const [i, j] = [Math.floor(fx), Math.floor(fy)];
      const [u, v] = [smooth(fx - i), smooth(fy - j)];
      const g = (a: number, b: number) => grid[((j + b) % cells) * cells + ((i + a) % cells)];
      return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v;
    };
  };
  const fine = [layer(256), layer(128), layer(48)];
  const soft = [layer(4), layer(9), layer(19), layer(41)];
  const bend = [layer(7), layer(15), layer(11), layer(23)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      out[at] = (random() * 0.3 + fine[0](x, y) * 0.3 + fine[1](x, y) * 0.25 + fine[2](x, y) * 0.15) * 255;
      const s = soft[0](x, y) * 0.48 + soft[1](x, y) * 0.28 + soft[2](x, y) * 0.16 + soft[3](x, y) * 0.08;
      out[at + 1] = Math.min(1, Math.max(0, (s - 0.5) * 1.7 + 0.5)) * 255;
      // A crack runs where two bent noises are equal.
      const gap = Math.abs(bend[0](x, y) * 0.7 + bend[1](x, y) * 0.3 - bend[2](x, y) * 0.7 - bend[3](x, y) * 0.3);
      out[at + 2] = Math.min(1, gap * 34) * 255;
    }
  }
  return out;
}

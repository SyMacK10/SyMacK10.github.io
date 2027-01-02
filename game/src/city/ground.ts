import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { seeded } from '../core/random';
import { STREETS } from './streets';

/** What a piece of ground is, for the shader: kept where a colour's transparency would be. */
const KIND = { road: 0, paint: 0.5, walk: 1 };
type Kind = keyof typeof KIND;

const ASPHALT = '#4a4c50';
const PATCH = '#3c3e42';
const WALK = '#8f8d88';
const CURB = '#a3a19b';
const WHITE = '#c9c9c4';
const YELLOW = '#c79a32';
const IRON = '#2c2c2e';
/** Paint lies this far above the asphalt, so that the two do not fight over a pixel. */
const LIFT = 0.008;

/** Roads, pavements and everything painted on them. */
export function layGround(): VertexData {
  const out = { positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] };
  const { curbX, curbZ, curb, avenue, street, reach } = STREETS;

  const piece = (corners: number[][], normal: number[], hex: string, kind: Kind) => {
    const start = out.positions.length / 3;
    const c = Color3.FromHexString(hex).toLinearSpace();
    for (const p of corners) {
      out.positions.push(...p);
      out.normals.push(...normal);
      out.colors.push(c.r, c.g, c.b, KIND[kind]);
    }
    for (let i = 2; i < corners.length; i++) out.indices.push(start, start + i, start + i - 1);
  };
  const flat = (x0: number, z0: number, x1: number, z1: number, y: number, hex: string, kind: Kind) =>
    piece([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], [0, 1, 0], hex, kind);
  const around = (x: number, z: number, r: number, hex: string, y = LIFT * 1.5) =>
    piece(Array.from({ length: 16 }, (_, i) => [x + Math.sin((i / 8) * Math.PI) * r, y, z + Math.cos((i / 8) * Math.PI) * r]), [0, 1, 0], hex, 'paint');

  const far = reach + 15;
  flat(-far, -far, far, far, 0, ASPHALT, 'road');

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const [x0, x1] = [Math.min(sx * curbX, sx * far), Math.max(sx * curbX, sx * far)];
      const [z0, z1] = [Math.min(sz * curbZ, sz * far), Math.max(sz * curbZ, sz * far)];
      flat(x0, z0, x1, z1, curb, WALK, 'walk');
      // A granite edge, and its side.
      const e = 0.18;
      flat(Math.min(sx * curbX, sx * (curbX + e)), z0, Math.max(sx * curbX, sx * (curbX + e)), z1, curb + 0.004, CURB, 'walk');
      flat(x0, Math.min(sz * curbZ, sz * (curbZ + e)), x1, Math.max(sz * curbZ, sz * (curbZ + e)), curb + 0.004, CURB, 'walk');
      const side = [[sx * curbX, 0, sx > 0 ? z1 : z0], [sx * curbX, curb, sx > 0 ? z1 : z0], [sx * curbX, curb, sx > 0 ? z0 : z1], [sx * curbX, 0, sx > 0 ? z0 : z1]];
      piece(side, [-sx, 0, 0], CURB, 'walk');
      const front = [[sz > 0 ? x0 : x1, 0, sz * curbZ], [sz > 0 ? x0 : x1, curb, sz * curbZ], [sz > 0 ? x1 : x0, curb, sz * curbZ], [sz > 0 ? x1 : x0, 0, sz * curbZ]];
      piece(front, [0, 0, -sz], CURB, 'walk');
    }
  }

  const mark = (x0: number, z0: number, x1: number, z1: number, hex = WHITE) =>
    flat(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), LIFT, hex, 'paint');
  const [stopZ, stopX] = [street + 0.9, avenue + 0.9];
  for (const s of [-1, 1]) {
    // The avenue: two lanes each way and one to park in.
    for (const x of [-0.16, 0.16]) mark(x - 0.06, s * stopZ, x + 0.06, s * far, YELLOW);
    for (const x of [-3.5, 3.5]) for (let z = stopZ + 1.5; z < far; z += 9) mark(x - 0.06, s * z, x + 0.06, s * (z + 3));
    for (const x of [-6.9, 6.9]) mark(x - 0.05, s * (stopZ + 9), x + 0.05, s * far);
    mark(s * 0.4, -s * stopZ, s * 6.9, -s * (stopZ + 0.45));
    // The side street: one lane each way.
    for (const z of [-0.14, 0.14]) mark(s * stopX, z - 0.05, s * far, z + 0.05, YELLOW);
    mark(-s * stopX, -s * 0.35, -s * (stopX + 0.45), -s * (curbZ - 1.3));
    // Zebra crossings on all four sides.
    for (let x = -curbX + 0.55; x < curbX; x += 1.12) mark(x, s * (curbZ + 0.9), x + 0.5, s * (street - 0.5));
    for (let z = -curbZ + 0.5; z < curbZ - 0.3; z += 1.1) mark(s * (curbX + 0.9), z, s * (avenue - 0.6), z + 0.5);
  }

  const random = seeded(12);
  for (let i = 0; i < 46; i++) {
    const along = (random() - 0.5) * 150;
    const across = (random() - 0.5) * 2;
    const long = 1.5 + random() * 7;
    const wide = 0.9 + random() * 1.6;
    if (i % 3) flat(across * 7 - wide / 2, along, across * 7 + wide / 2, along + long, LIFT * 0.5, PATCH, 'road');
    else flat(along, across * 4 - wide / 2, along + long, across * 4 + wide / 2, LIFT * 0.5, PATCH, 'road');
  }
  for (const [x, z] of [[1.8, -20], [-5.2, -14], [5.3, 3.1], [-1.9, 17], [5.1, 29], [-5.3, 41], [-20, 2.4], [26, -2.7], [2, -43], [-5, -52], [1.8, 64]]) around(x, z, 0.36, IRON);

  const data = new VertexData();
  data.positions = Float32Array.from(out.positions);
  data.normals = Float32Array.from(out.normals);
  data.colors = Float32Array.from(out.colors);
  data.indices = Uint32Array.from(out.indices);
  return data;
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

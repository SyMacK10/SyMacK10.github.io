import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Random } from '../core/random';
import { BUILT } from './models';
import { kind, lampPosts, sheltersIn, signalPosts } from './posts';
import { crossings, ends, STREETS, type Grid } from './streets';
import { legsAt, RAIL } from './rail';
import { Shape } from './Shape';
import { bladeCut, BLADE_COUNT, FRONT_COUNT, frontCut, posterCut, type Cut } from './signs';
import { FACADES } from './facades';
import type { Tower } from './skyline';

/** A light that has a halo around it in the damp air. */
export interface Glow {
  at: [number, number, number];
  color: string;
  /** Metres across. */
  size: number;
  strength: number;
  /** Which way it shines; all ways if left out. */
  way?: [number, number, number];
}

const { avenue: A, street: S, curb } = STREETS;

const AWNINGS = ['#5a1a1c', '#1f3d33', '#22304a', '#6b5a3a', '#2a2a2c', '#7a3a1e'];

/** A flat picture from the sheet of signs, standing upright. */
class Boards {
  readonly data = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], indices: [] as number[] };

  /** `right` is to the right of who reads it. */
  add([x, y, z]: number[], right: number[], width: number, height: number, [u0, v0, u1, v1]: Cut['uv']): void {
    const { positions, normals, uvs, indices } = this.data;
    const start = positions.length / 3;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      positions.push(x + right[0] * width * a, y + height * b, z + right[1] * width * a);
      normals.push(right[1], 0, -right[0]);
      uvs.push(a < 0 ? u0 : u1, b < 0 ? v0 : v1);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  build(): VertexData {
    const data = new VertexData();
    data.positions = Float32Array.from(this.data.positions);
    data.normals = Float32Array.from(this.data.normals);
    data.uvs = Float32Array.from(this.data.uvs);
    data.indices = Uint32Array.from(this.data.indices);
    return data;
  }
}

export interface Dressing {
  /** Ledges, roofs, awnings and sign boxes on the buildings. */
  trim: Shape;
  /** Lamps and signals on the pavement. */
  posts: Shape;
  boards: VertexData;
  glows: Glow[];
}

export function dressStreets(grid: Grid, towers: readonly Tower[], random: Random): Dressing {
  const all = crossings(grid);
  /** Whether a wall at `v` that looks towards lower numbers, or higher ones, looks out on one of these streets. */
  const faces = (lines: readonly number[], v: number, way: 1 | -1, half: number) => lines.some((at) => (v - at) * way > 0 && (v - at) * way < half + 1);
  const trim = new Shape();
  const posts = new Shape();
  const boards = new Boards();
  const glows: Glow[] = [];
  let front = Math.floor(random() * FRONT_COUNT);
  let blade = 0;

  for (const t of towers) {
    const style = FACADES[t.style];
    const [x0, z0, x1, z1] = t.plot;
    const old = t.style === 'limestone' || t.style === 'gothic' || t.style === 'chicago';
    const ledge = (inset: number, y: number, out: number, tall: number, hex: string, finish: string) =>
      trim.paint(hex, finish).box([x0 + inset - out, y, z0 + inset - out], [x1 - inset + out, y + tall, z1 - inset + out], '');
    // Between shops and offices.
    ledge(0, t.shops - 0.3, old ? 0.42 : 0.16, 0.42, old ? style.wall : '#26282a', old ? 'stone' : 'iron');
    t.tiers.forEach(({ top, inset }, i) => {
      if (old) {
        ledge(inset, top - 0.5, 0.7, 0.55, style.wall, 'stone');
        ledge(inset, top - 1.1, 0.35, 0.5, style.panel, 'stone');
        ledge(inset, top, 0.1, 0.9, style.wall, 'stone');
        if (i === 0 && top > 24) ledge(inset, t.shops + style.floor * 2 - 0.16, 0.24, 0.3, style.wall, 'stone');
      } else ledge(inset, top - 0.1, 0.1, 1.1, style.panel, 'concrete');
    });
    const roof = t.tiers[t.tiers.length - 1];
    const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    trim.paint('#4c4e50', 'concrete').block([mx, roof.top + 2, mz], [(x1 - x0) * 0.35, 5, (z1 - z0) * 0.35], 'y');
    if (roof.top > 110) trim.paint('#5c6064', 'iron').tube([mx, roof.top + 4, mz], [mx, roof.top + 30, mz], 0.5, 0.12, 6);

    // Shop fronts on whichever sides face a street.
    const sides: { from: number[]; right: number[]; length: number; faces: boolean }[] = [
      { from: [x0, z0], right: [1, 0], length: x1 - x0, faces: faces(grid.streets, z0, 1, S) },
      { from: [x1, z0], right: [0, 1], length: z1 - z0, faces: t.square || faces(grid.avenues, x1, -1, A) },
      { from: [x1, z1], right: [-1, 0], length: x1 - x0, faces: faces(grid.streets, z1, -1, S) },
      { from: [x0, z1], right: [0, -1], length: z1 - z0, faces: faces(grid.avenues, x0, 1, A) },
    ];
    for (const { from, right, length, faces: seen } of sides) {
      if (!seen || t.plain) continue;
      const bays = Math.max(1, Math.round(length / FACADES.shops.bay));
      const bay = length / bays;
      // Away from the wall, towards the street.
      const out = [right[1], -right[0]];
      const spot = (along: number, y: number, off: number): number[] => [from[0] + right[0] * along + out[0] * off, y, from[1] + right[1] * along + out[1] * off];
      const slab = (a: number, b: number, y: number, tall: number, near: number, far: number) => {
        const [p, q] = [spot(a, y, near), spot(b, y + tall, far)];
        trim.box([Math.min(p[0], q[0]), p[1], Math.min(p[2], q[2])], [Math.max(p[0], q[0]), q[1], Math.max(p[2], q[2])]);
      };
      const [midX, midZ] = [from[0] + (right[0] * length) / 2, from[1] + (right[1] * length) / 2];
      const distance = Math.min(...all.map(([x, z]) => Math.hypot(midX - x, midZ - z)));
      for (let i = 0; i < bays; ) {
        const wide = Math.min(bays - i, 1 + Math.floor(random() * 2.4));
        const [a, b] = [i * bay + 0.3, (i + wide) * bay - 0.3];
        i += wide;
        const roll = random();
        if (roll < 0.86) {
          const cut = frontCut(front++);
          const w = Math.min(b - a, 5.4);
          trim.paint('#1b1d1f', 'iron');
          slab((a + b - w) / 2 - 0.08, (a + b + w) / 2 + 0.08, 3.98, 0.76, 0, 0.16);
          boards.add(spot((a + b) / 2, 4.36, 0.175), right, w, 0.62, cut.uv);
          if (cut.glow) glows.push({ at: spot((a + b) / 2, 4.36, 0.5) as Glow['at'], color: cut.glow, size: 5.4, strength: 0.2, way: [out[0], 0, out[1]] });
        }
        if (roll < 0.42 && distance < 120) {
          // An awning: a slope, its two ends and a hanging edge.
          const hex = AWNINGS[Math.floor(random() * AWNINGS.length)];
          const [lo, hi] = [3.0, 3.9];
          const p = (along: number, y: number, off: number) => spot(along, y, off) as [number, number, number];
          trim.paint(hex, 'cloth').quad(p(a, lo, 1.35), p(a, hi, 0.05), p(b, hi, 0.05), p(b, lo, 1.35)).quad(p(a, lo, 1.35), p(b, lo, 1.35), p(b, hi, 0.05), p(a, hi, 0.05));
          trim.quad(p(a, lo - 0.24, 1.35), p(a, lo, 1.35), p(b, lo, 1.35), p(b, lo - 0.24, 1.35)).quad(p(b, lo - 0.24, 1.35), p(b, lo, 1.35), p(a, lo, 1.35), p(a, lo - 0.24, 1.35));
          trim.face(p(a, lo, 1.35), p(a, lo, 0.05), p(a, hi, 0.05)).face(p(a, lo, 1.35), p(a, hi, 0.05), p(a, lo, 0.05));
          trim.face(p(b, lo, 1.35), p(b, hi, 0.05), p(b, lo, 0.05)).face(p(b, lo, 1.35), p(b, lo, 0.05), p(b, hi, 0.05));
        }
        // Upright signs stick out over the pavement, and can be read from both ways.
        if (roll > 0.62 && distance < 130) {
          const cut = bladeCut(blade++ % BLADE_COUNT);
          const y = 5.6 + random() * 2 + 2.7;
          const along = a + 0.2;
          trim.paint('#17181a', 'iron');
          slab(along - 0.14, along + 0.14, y - 2.72, 5.44, 0.3, 1.76);
          slab(along - 0.05, along + 0.05, y + 1.8, 0.1, 0, 0.4);
          slab(along - 0.05, along + 0.05, y - 1.8, 0.1, 0, 0.4);
          boards.add(spot(along - 0.155, y, 1.03), out, 1.34, 5.3, cut.uv);
          boards.add(spot(along + 0.155, y, 1.03), [-out[0], -out[1]], 1.34, 5.3, cut.uv);
          for (const d of [-0.5, 0.5]) glows.push({ at: spot(along + d, y, 1.03) as Glow['at'], color: cut.glow as string, size: 9, strength: 0.34, way: [right[0] * Math.sign(d), 0, right[1] * Math.sign(d)] });
        }
      }
    }
  }

  for (const { x, z, yaw } of lampPosts(grid)) {
    posts.add(lampShape(), [x, curb, z], yaw);
    glows.push({ at: [x + Math.cos(yaw) * 2.35, curb + 8.38, z - Math.sin(yaw) * 2.35], color: '#ffcf8c', size: 4.6, strength: 0.75 });
  }
  for (const { pos, yaw, axis } of signalPosts(grid)) posts.add(BUILT[kind(axis)](), pos, yaw);
  // Small lamps under the railway.
  const { west, east } = ends(grid);
  for (const x of grid.elevated ? legsAt(grid, west, east) : []) {
    posts.paint('#22282a', 'iron').block([x, RAIL.under - 0.1, 0], [0.2, 0.2, 1.1]);
    posts.paint('#ffe2b4', 'glassware', 'lamp').block([x, RAIL.under - 0.22, 0], [0.16, 0.05, 0.9], 'Y');
    glows.push({ at: [x, RAIL.under - 0.3, 0], color: '#ffd59a', size: 3.4, strength: 0.6 });
  }
  // Shelters with a lit poster at their end.
  sheltersIn(grid).forEach(([x, z], i) => {
    posts.paint('#2a2e31', 'iron').block([x, curb + 2.5, z], [1.7, 0.1, 4.6]);
    for (const dz of [-2.15, 2.15]) for (const dx of [-0.7, 0.7]) posts.block([x + dx, curb + 1.25, z + dz], [0.07, 2.5, 0.07], 'yY');
    posts.block([x, curb + 0.48, z], [0.42, 0.06, 3.4]).block([x, curb + 0.24, z - 1.4], [0.3, 0.44, 0.06]).block([x, curb + 0.24, z + 1.4], [0.3, 0.44, 0.06]);
    for (const s of [-1, 1]) {
      posts.paint('#1b1e20', 'iron').block([x, curb + 1.3, z + s * 2.3], [1.36, 2.1, 0.14]);
      boards.add([x, curb + 1.3, z + s * 2.38], [-s, 0], 1.16, 1.96, posterCut(i * 2 + (s > 0 ? 1 : 0)).uv);
      glows.push({ at: [x, curb + 1.3, z + s * 2.7], color: '#dfe8ff', size: 4, strength: 0.3, way: [0, 0, s] });
    }
  });
  return { trim, posts, boards: boards.build(), glows };
}

let lamp: Shape | null = null;
const lampShape = () => (lamp ??= BUILT.lamp());

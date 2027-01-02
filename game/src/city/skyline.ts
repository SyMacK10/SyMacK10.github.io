import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { draw, type Random } from '../core/random';
import { FACADES, type FacadeName } from './facades';

/** A stack of boxes on one plot, each smaller than the one below it. */
export interface Tower {
  /** The plot: west, south, east and north edge. */
  plot: readonly [number, number, number, number];
  style: FacadeName;
  /** Top of each box and how far its walls stand back from the edges of the plot. */
  tiers: { top: number; inset: number }[];
  /** Height of the shops at its foot, or 0 for none. */
  shops: number;
  seed: number;
  /** No signs and awnings: something else stands in front of it. */
  plain?: boolean;
  /** Its east side looks out on a square. */
  square?: boolean;
}

/** Where streets run: half the distance between the walls on either side. */
export interface Streets {
  avenue: number;
  street: number;
  /** How far the walls go on. */
  reach: number;
}

export const SHOPS = 5;
export const STYLES: FacadeName[] = ['limestone', 'bronze', 'curtain', 'chicago', 'ribbon', 'gothic'];
/** Heights a style comes in. */
export const TALL: Record<FacadeName, [number, number]> = {
  limestone: [48, 92], bronze: [80, 150], curtain: [70, 155], chicago: [34, 62], ribbon: [44, 88], gothic: [60, 120], shops: [5, 5],
};

/** Steps back as it goes up, the way the old zoning rules wanted it. Glass towers go straight up. */
export function stack(style: FacadeName, height: number, width: number, random: Random): Tower['tiers'] {
  const { floor } = FACADES[style];
  const whole = (h: number) => SHOPS + Math.round((h - SHOPS) / floor) * floor;
  if (style === 'bronze' || style === 'curtain' || style === 'ribbon' || style === 'chicago') {
    return random() < 0.5 && style !== 'chicago'
      ? [{ top: whole(14 + random() * 10), inset: 0 }, { top: whole(height), inset: Math.min(4, width * 0.12) }]
      : [{ top: whole(height), inset: 0 }];
  }
  const step = Math.min(5, width * 0.11);
  return [
    { top: whole(height * 0.5), inset: 0 },
    { top: whole(height * 0.78), inset: step },
    { top: whole(height), inset: step * 2 },
  ];
}

/** Rows of towers along both streets, wall to wall. The four at the crossing are given; the others are drawn by lot. */
export function raiseSkyline(streets: Streets, corners: readonly Tower[], random: Random): Tower[] {
  const towers = [...corners];
  const { avenue, street, reach } = streets;
  let last: FacadeName = 'limestone';
  const row = (from: number, place: (a: number, b: number, back: number) => Tower['plot']) => {
    for (let at = from; at < reach; ) {
      const [style] = draw(STYLES.filter((s) => s !== last), 1, random);
      last = style;
      const { bay } = FACADES[style];
      const width = Math.round((15 + random() * 15) / bay) * bay;
      const [low, high] = TALL[style];
      const height = low + random() * (high - low);
      // An alley now and then.
      const gap = random() < 0.22 ? 3.5 : 0;
      const back = Math.round((20 + random() * 8) / bay) * bay;
      towers.push({ plot: place(at, at + width, back), style, tiers: stack(style, height, width, random), shops: SHOPS, seed: Math.floor(random() * 250) + 1 });
      at += width + gap;
    }
  };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const order = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);
      const corner = corners.find((t) => Math.sign(t.plot[0]) === sx && Math.sign(t.plot[1]) === sz);
      const [endX, endZ] = corner ? [Math.max(Math.abs(corner.plot[0]), Math.abs(corner.plot[2])), Math.max(Math.abs(corner.plot[1]), Math.abs(corner.plot[3]))] : [avenue, street];
      row(endZ, (a, b, back) => {
        const [x0, x1] = order(sx * avenue, sx * (avenue + back));
        const [z0, z1] = order(sz * a, sz * b);
        return [x0, z0, x1, z1];
      });
      row(endX, (a, b, back) => {
        const [x0, x1] = order(sx * a, sx * b);
        const [z0, z1] = order(sz * street, sz * (street + back));
        return [x0, z0, x1, z1];
      });
    }
  }
  return towers;
}

interface Walls {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

const empty = (): Walls => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });

/** One upright rectangle. `right` points to the right of someone who looks at it. */
function wall(out: Walls, [x, y, z]: number[], right: number[], width: number, height: number, u: [number, number], v: [number, number], seed: number): void {
  const start = out.positions.length / 3;
  const normal = [right[2], 0, -right[0]];
  for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    out.positions.push(x + right[0] * width * a, y + height * b, z + right[2] * width * a);
    out.normals.push(...normal);
    out.uvs.push(u[a], v[b]);
    out.colors.push(1, 1, 1, seed / 255);
  }
  out.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

/** All the walls of one style, in one mesh. Texture coordinates count tiles, that is two bays and two floors. */
export function raiseWalls(towers: readonly Tower[], style: FacadeName): VertexData | null {
  const out = empty();
  const { bay, floor } = FACADES[style];
  const ring = ([x0, z0, x1, z1]: readonly number[], inset: number, y0: number, y1: number, seed: number) => {
    const [a, b, c, d] = [x0 + inset, z0 + inset, x1 - inset, z1 - inset];
    const rows: [number, number] = [0, Math.max(1, Math.round((y1 - y0) / floor)) / 2];
    const sides: [number[], number[], number][] = [
      [[a, y0, b], [1, 0, 0], c - a],
      [[c, y0, b], [0, 0, 1], d - b],
      [[c, y0, d], [-1, 0, 0], c - a],
      [[a, y0, d], [0, 0, -1], d - b],
    ];
    sides.forEach(([from, right, width], i) => {
      const bays = Math.max(1, Math.round(width / bay)) / 2;
      // Each side gets windows of its own.
      wall(out, from, right, width, y1 - y0, [i * 64, i * 64 + bays], rows, seed);
    });
  };
  for (const t of towers) {
    let y = t.shops;
    if (style === 'shops') {
      if (t.shops) ring(t.plot, 0, 0, t.shops, t.seed);
      continue;
    }
    if (t.style !== style) continue;
    for (const { top, inset } of t.tiers) {
      ring(t.plot, inset, y, top, t.seed);
      y = top;
    }
  }
  if (out.indices.length === 0) return null;
  const data = new VertexData();
  Object.assign(data, {
    positions: Float32Array.from(out.positions),
    normals: Float32Array.from(out.normals),
    uvs: Float32Array.from(out.uvs),
    colors: Float32Array.from(out.colors),
    indices: Uint32Array.from(out.indices),
  });
  return data;
}

/** A darker or paler version of a colour. */
export function shade(hex: string, by: number): string {
  const c = Color3.FromHexString(hex);
  return new Color3(Math.min(1, c.r * by), Math.min(1, c.g * by), Math.min(1, c.b * by)).toHexString();
}

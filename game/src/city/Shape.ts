import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { finishSpot } from '../render/finish';

/** What a part does besides lying there: nothing, shine, shine as brightly as its body says, or take its body's colour. */
export const ROLE = { plain: 0, lamp: 0.5, signal: 0.25, painted: 1 } as const;
export type Role = keyof typeof ROLE;

export type Point = readonly [number, number, number];

const normalOf = (a: Point, b: Point, c: Point): [number, number, number] => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

/** Builds a model in code, out of boxes, tubes and skins. Every part has one colour and is made of one thing. */
export class Shape {
  private readonly points: Point[] = [];
  private readonly colors: [number, number, number][] = [];
  private readonly finishes: number[] = [];
  private readonly roles: number[] = [];
  private color: [number, number, number] = [1, 1, 1];
  private role: number = ROLE.plain;
  private finish = 0;

  /** For everything that is added from here on. */
  paint(hex: string, finish: string, role: Role = 'plain'): this {
    this.role = ROLE[role];
    const { r, g, b } = Color3.FromHexString(hex).toLinearSpace();
    this.color = [r, g, b];
    this.finish = finishSpot(finish);
    return this;
  }

  get triangles(): number {
    return this.points.length / 3;
  }

  /** Clockwise when seen from the side that shows. */
  face(a: Point, b: Point, c: Point): this {
    if (Math.hypot(...normalOf(a, b, c)) < 1e-9) return this;
    this.points.push(a, b, c);
    for (let i = 0; i < 3; i++) {
      this.colors.push(this.color);
      this.finishes.push(this.finish);
      this.roles.push(this.role);
    }
    return this;
  }

  quad(a: Point, b: Point, c: Point, d: Point): this {
    return this.face(a, b, c).face(a, c, d);
  }

  /** Between two corners. `skip` leaves out sides nobody sees: any of x, X, y, Y, z and Z, a capital for the far one. */
  box([x0, y0, z0]: Point, [x1, y1, z1]: Point, skip = ''): this {
    if (!skip.includes('X')) this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    if (!skip.includes('x')) this.quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]);
    if (!skip.includes('Y')) this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    if (!skip.includes('y')) this.quad([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]);
    if (!skip.includes('Z')) this.quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]);
    if (!skip.includes('z')) this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    return this;
  }

  /** By its middle and its size. */
  block([x, y, z]: Point, [w, h, d]: Point, skip = ''): this {
    return this.box([x - w / 2, y - h / 2, z - d / 2], [x + w / 2, y + h / 2, z + d / 2], skip);
  }

  /** A tube from one point to another, as wide as `r0` at the start and `r1` at the end, closed at both. */
  tube(from: Point, to: Point, r0: number, r1 = r0, sides = 10): this {
    const along = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(...along);
    const d: Point = [along[0] / length, along[1] / length, along[2] / length];
    const aside: Point = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const raw = normalOf([0, 0, 0], d, aside);
    const size = Math.hypot(...raw);
    const a: Point = [raw[0] / size, raw[1] / size, raw[2] / size];
    const b = normalOf([0, 0, 0], d, a);
    const ring = (at: Point, r: number) =>
      Array.from({ length: sides }, (_, i): Point => {
        const t = (i / sides) * Math.PI * 2;
        const [c, s] = [Math.cos(t) * r, Math.sin(t) * r];
        return [at[0] + a[0] * c + b[0] * s, at[1] + a[1] * c + b[1] * s, at[2] + a[2] * c + b[2] * s];
      });
    const [low, high] = [ring(from, r0), ring(to, r1)];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(low[i], low[j], high[j], high[i]);
      this.face(from, low[j], low[i]);
      this.face(to, high[i], high[j]);
    }
    return this;
  }

  /** Everything from `start` on, a triangle count, once more on the other side of the plane x = 0. */
  mirror(start = 0): this {
    const n = this.points.length;
    for (let i = start * 3; i < n; i += 3) {
      for (const k of [0, 2, 1]) {
        const [x, y, z] = this.points[i + k];
        this.points.push([-x, y, z]);
        this.colors.push(this.colors[i + k]);
        this.finishes.push(this.finishes[i + k]);
        this.roles.push(this.roles[i + k]);
      }
    }
    return this;
  }

  /** Another shape, moved and turned about the vertical. */
  add(other: Shape, [x, y, z]: Point = [0, 0, 0], yaw = 0): this {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    other.points.forEach(([px, py, pz], i) => {
      this.points.push([x + px * c + pz * s, y + py, z - px * s + pz * c]);
      this.colors.push(other.colors[i]);
      this.finishes.push(other.finishes[i]);
      this.roles.push(other.roles[i]);
    });
    return this;
  }

  /** As a model. Edges sharper than `crease` degrees stay sharp and the rest are rounded. */
  build(crease = 35): VertexData {
    const { points } = this;
    const flat = new Float32Array(points.length * 3);
    for (let i = 0; i < points.length; i += 3) {
      const n = normalOf(points[i], points[i + 1], points[i + 2]);
      for (let k = 0; k < 3; k++) flat.set(n, (i + k) * 3);
    }
    const near = new Map<string, number[]>();
    const key = (p: Point) => p.map((v) => Math.round(v * 2000)).join();
    points.forEach((p, i) => {
      const k = key(p);
      const list = near.get(k);
      if (list) list.push(i);
      else near.set(k, [i]);
    });
    const least = Math.cos((crease * Math.PI) / 180);
    const out = { positions: [] as number[], normals: [] as number[], colors: [] as number[], uvs2: [] as number[], indices: [] as number[] };
    const seen = new Map<string, number>();
    points.forEach((p, i) => {
      const own = flat.subarray(i * 3, i * 3 + 3);
      const length = Math.hypot(...own);
      const sum = [0, 0, 0];
      for (const j of near.get(key(p)) ?? []) {
        const other = flat.subarray(j * 3, j * 3 + 3);
        const facing = (own[0] * other[0] + own[1] * other[1] + own[2] * other[2]) / (length * Math.hypot(...other));
        if (facing > least) for (let k = 0; k < 3; k++) sum[k] += other[k];
      }
      const size = Math.hypot(...sum);
      const n = sum.map((v) => v / size);
      const color = this.colors[i];
      const id = `${key(p)}|${n.map((v) => Math.round(v * 60)).join()}|${color.join()}|${this.finishes[i]}|${this.roles[i]}`;
      let at = seen.get(id);
      if (at === undefined) {
        seen.set(id, (at = seen.size));
        out.positions.push(...p);
        out.normals.push(...n);
        out.colors.push(...color, this.roles[i]);
        out.uvs2.push(this.finishes[i], 0.5);
      }
      out.indices.push(at);
    });
    // Babylon counts the corners of a triangle the other way round.
    for (let i = 0; i < out.indices.length; i += 3) [out.indices[i + 1], out.indices[i + 2]] = [out.indices[i + 2], out.indices[i + 1]];
    const data = new VertexData();
    data.positions = Float32Array.from(out.positions);
    data.normals = Float32Array.from(out.normals);
    data.colors = Float32Array.from(out.colors);
    data.uvs2 = Float32Array.from(out.uvs2);
    data.indices = Uint32Array.from(out.indices);
    return data;
  }
}

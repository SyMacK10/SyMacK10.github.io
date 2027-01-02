import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as watlas from 'watlas';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';

/** Share of the texture, along the bottom, kept free for flat colours. */
export const STRIP = 1 / 32;

/** The full-size model, re-posed onto a shared skeleton so that every character can use the same one. */
export function readModel(glb, rig, shared) {
  const skin = glb.doc.skins[0];
  const { attributes: a, indices } = glb.doc.meshes[0].primitives[0];
  const position = glb.accessor(a.POSITION);
  const normal = glb.accessor(a.NORMAL);
  const joints = glb.accessor(a.JOINTS_0);
  const weights = glb.accessor(a.WEIGHTS_0);
  // From this model's bind pose to the same joint of the shared skeleton.
  const move = skin.joints.map((_, j) => {
    const to = rig.remap[j];
    return Matrix.Invert(rig.bind[to]).multiply(shared.bind[to]);
  });
  const count = position.length / 3;
  const v = new Vector3();
  const sum = new Vector3();
  const part = new Vector3();
  for (let i = 0; i < count; i++) {
    v.set(-position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
    sum.setAll(0);
    for (let k = 0; k < 4; k++) {
      const w = weights[i * 4 + k];
      if (w > 0) sum.addInPlace(Vector3.TransformCoordinatesToRef(v, move[joints[i * 4 + k]], part).scaleInPlace(w));
    }
    sum.toArray(position, i * 3);
    normal[i * 3] *= -1;
    for (let k = 0; k < 4; k++) joints[i * 4 + k] = rig.remap[joints[i * 4 + k]];
  }
  return { position, normal, uv: glb.accessor(a.TEXCOORD_0), index: Uint32Array.from(glb.accessor(indices)), joints, weights };
}

/**
 * Fewer triangles, ignoring the original texture layout, with extra detail kept in the face.
 * Heads are made of many small pieces, which are the first to go when very few triangles are left. `head` sets some aside for them.
 */
export async function simplify(model, triangles, neck, head = 0) {
  await MeshoptSimplifier.ready;
  const same = MeshoptSimplifier.generatePositionRemap(model.position, 3);
  const welded = Uint32Array.from(model.index, (i) => same[i]);
  const stretched = Float32Array.from(model.position);
  for (let i = 0; i < stretched.length; i += 3) {
    const up = stretched[i + 1] - neck.y;
    if (up <= 0) continue;
    const k = 1 + Math.min(1, up / 0.08) * 0.8;
    stretched[i] = neck.x + (stretched[i] - neck.x) * k;
    stretched[i + 1] = neck.y + up * 1.8;
    stretched[i + 2] = neck.z + (stretched[i + 2] - neck.z) * k;
  }
  const [index] = MeshoptSimplifier.simplify(welded, stretched, 3, triangles * 3, 1, ['Permissive']);
  if (!head) return index;
  const part = (within) => {
    const out = [];
    for (let i = 0; i < welded.length; i += 3) {
      const up = Math.min(...[0, 1, 2].map((k) => model.position[welded[i + k] * 3 + 1])) - neck.y;
      if (within(up)) out.push(welded[i], welded[i + 1], welded[i + 2]);
    }
    return Uint32Array.from(out);
  };
  // They overlap a little, so that no gap shows at the neck.
  const body = part((up) => up < 0.05);
  const above = part((up) => up >= 0);
  const [low] = MeshoptSimplifier.simplify(body, model.position, 3, (triangles - head) * 3, 1, ['Permissive']);
  const [top] = MeshoptSimplifier.simplifySloppy(above, model.position, 3, null, head * 3, 1);
  return Uint32Array.from([...low, ...top]);
}

/** A new texture layout. Returns the vertices to keep, by their number in `model`, with their new coordinates. */
export async function unwrap(model, index, size) {
  await watlas.Initialize();
  const [compact, count] = MeshoptSimplifier.compactMesh(index);
  const source = new Uint32Array(count);
  compact.forEach((to, from) => {
    if (to !== 0xffffffff) source[to] = from;
  });
  const pick = (array) => Float32Array.from({ length: count * 3 }, (_, i) => array[source[Math.floor(i / 3)] * 3 + (i % 3)]);
  const atlas = new watlas.Atlas();
  atlas.addMesh({
    vertexCount: count,
    vertexPositionData: pick(model.position),
    vertexPositionStride: 12,
    vertexNormalData: pick(model.normal),
    vertexNormalStride: 12,
    indexCount: index.length,
    indexData: index,
  });
  // Few, large islands: many small ones smear into each other when drawn from far away.
  atlas.generate({ maxIterations: 4, maxCost: 12, normalSeamWeight: 1 }, { resolution: Math.floor(size * (1 - STRIP)), padding: Math.max(2, size / 512), bilinear: true });
  const mesh = atlas.getMesh(0);
  const from = [];
  const uv = [];
  const across = atlas.width;
  const down = Math.max(atlas.height, 1);
  const fit = Math.max(across / size, down / (size * (1 - STRIP))) * size;
  for (let i = 0; i < mesh.vertexCount; i++) {
    const vertex = mesh.getVertex(i);
    from.push(source[vertex.xref]);
    uv.push(vertex.uv[0] / fit, vertex.uv[1] / fit);
  }
  const laid = new Uint32Array(mesh.indexCount);
  mesh.getIndexArray(laid);
  if (atlas.atlasCount !== 1) throw new Error(`The texture layout needs ${atlas.atlasCount} pages`);
  atlas.delete();
  return { from: Uint32Array.from(from), uv: Float32Array.from(uv), index: laid };
}

const CELL = 0.005;

/** Looks up the closest point on the full-size model, through a grid of the triangles in each cell. */
class Surface {
  constructor(model) {
    this.model = model;
    this.hit = { triangle: -1, u: 0, v: 0, distance: 0 };
    const { position: p } = model;
    this.low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) {
      this.low[i % 3] = Math.min(this.low[i % 3], p[i]);
      high[i % 3] = Math.max(high[i % 3], p[i]);
    }
    this.size = high.map((v, c) => Math.floor((v - this.low[c]) / CELL) + 1);
    const cells = this.size[0] * this.size[1] * this.size[2];
    // Two passes: count, then fill.
    this.start = new Uint32Array(cells + 1);
    this.each((cell) => this.start[cell + 1]++);
    for (let i = 0; i < cells; i++) this.start[i + 1] += this.start[i];
    this.list = new Uint32Array(this.start[cells]);
    const next = this.start.slice();
    this.each((cell, t) => (this.list[next[cell]++] = t));
  }

  each(visit) {
    const { position: p, index } = this.model;
    const [w, h] = this.size;
    const from = [0, 0, 0];
    const to = [0, 0, 0];
    for (let t = 0; t < index.length; t += 3) {
      for (let c = 0; c < 3; c++) {
        const [a, b, d] = [p[index[t] * 3 + c], p[index[t + 1] * 3 + c], p[index[t + 2] * 3 + c]];
        from[c] = Math.floor((Math.min(a, b, d) - this.low[c]) / CELL);
        to[c] = Math.floor((Math.max(a, b, d) - this.low[c]) / CELL);
      }
      for (let z = from[2]; z <= to[2]; z++) {
        for (let y = from[1]; y <= to[1]; y++) for (let x = from[0]; x <= to[0]; x++) visit((z * h + y) * w + x, t);
      }
    }
  }

  closest(x, y, z, nx, ny, nz) {
    const best = this.hit;
    best.triangle = -1;
    best.distance = Infinity;
    const [w, h, d] = this.size;
    const gx = (x - this.low[0]) / CELL;
    const gy = (y - this.low[1]) / CELL;
    const gz = (z - this.low[2]) / CELL;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    const cz = Math.floor(gz);
    // Everything nearer than this lies in the middle cell; each ring adds one cell.
    const margin = Math.min(gx - cx, 1 - gx + cx, gy - cy, 1 - gy + cy, gz - cz, 1 - gz + cz);
    for (let ring = 0; ring < 9; ring++) {
      if (best.distance < ((margin + ring - 1) * CELL) ** 2 && ring > 0) break;
      for (let k = -ring; k <= ring; k++) {
        const iz = cz + k;
        if (iz < 0 || iz >= d) continue;
        for (let j = -ring; j <= ring; j++) {
          const iy = cy + j;
          if (iy < 0 || iy >= h) continue;
          const step = Math.abs(k) === ring || Math.abs(j) === ring ? 1 : Math.max(1, ring * 2);
          for (let i = -ring; i <= ring; i += step) {
            const ix = cx + i;
            if (ix < 0 || ix >= w) continue;
            const cell = (iz * h + iy) * w + ix;
            for (let n = this.start[cell]; n < this.start[cell + 1]; n++) this.test(this.list[n], x, y, z, nx, ny, nz);
          }
        }
      }
    }
    return best;
  }

  test(t, x, y, z, nx, ny, nz) {
    const { position: p, normal: n, index } = this.model;
    const a = index[t] * 3;
    const b = index[t + 1] * 3;
    const c = index[t + 2] * 3;
    const facing =
      (n[a] + n[b] + n[c]) * nx + (n[a + 1] + n[b + 1] + n[c + 1]) * ny + (n[a + 2] + n[b + 2] + n[c + 2]) * nz;
    const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
    const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
    const dx = x - p[a], dy = y - p[a + 1], dz = z - p[a + 2];
    const d11 = e1x * e1x + e1y * e1y + e1z * e1z;
    const d12 = e1x * e2x + e1y * e2y + e1z * e2z;
    const d22 = e2x * e2x + e2y * e2y + e2z * e2z;
    const p1 = dx * e1x + dy * e1y + dz * e1z;
    const p2 = dx * e2x + dy * e2y + dz * e2z;
    const det = d11 * d22 - d12 * d12;
    let u = det > 0 ? (d22 * p1 - d12 * p2) / det : 0;
    let v = det > 0 ? (d11 * p2 - d12 * p1) / det : 0;
    // Close enough to exact for triangles a few millimetres across.
    u = Math.max(0, Math.min(1, u));
    v = Math.max(0, Math.min(1, v));
    if (u + v > 1) {
      const s = u + v;
      u /= s;
      v /= s;
    }
    const rx = dx - u * e1x - v * e2x;
    const ry = dy - u * e1y - v * e2y;
    const rz = dz - u * e1z - v * e2z;
    // The far side of thin cloth is close too, but faces away.
    const distance = rx * rx + ry * ry + rz * rz + (facing < 0.6 ? 0.0004 : 0);
    if (distance >= this.hit.distance) return;
    this.hit.triangle = t;
    this.hit.u = u;
    this.hit.v = v;
    this.hit.distance = distance;
  }
}

/** Paint the new layout with the full-size model's colours, and note which zone each pixel is in. */
export async function paint(glb, model, low, size, zoneOf) {
  const picture = glb.doc.textures[glb.doc.materials[0].pbrMetallicRoughness.baseColorTexture.index].source;
  const { data, info } = await sharp(glb.image(picture)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const surface = new Surface(model);
  const color = Buffer.alloc(size * size * 3);
  const zones = Buffer.alloc(size * size, 255);
  const { from, uv, index } = low;
  const { position: P, normal: N } = model;
  for (let t = 0; t < index.length; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]];
    const x = ids.map((i) => uv[i * 2] * size - 0.5);
    const y = ids.map((i) => uv[i * 2 + 1] * size - 0.5);
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    if (Math.abs(area) < 1e-9) continue;
    const v = ids.map((i) => from[i] * 3);
    const x0 = Math.max(0, Math.floor(Math.min(...x) - 1));
    const x1 = Math.min(size - 1, Math.ceil(Math.max(...x) + 1));
    const y0 = Math.max(0, Math.floor(Math.min(...y) - 1));
    const y1 = Math.min(size - 1, Math.ceil(Math.max(...y) + 1));
    // Half a pixel over the edge, so seams have something to blend with.
    const slack = 0.75 * (Math.hypot(x1 - x0, y1 - y0) / Math.abs(area));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const b = ((px - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (py - y[0])) / area;
        const c = ((x[1] - x[0]) * (py - y[0]) - (px - x[0]) * (y[1] - y[0])) / area;
        const a = 1 - b - c;
        if (Math.min(a, b, c) < -slack) continue;
        const at = py * size + px;
        const inside = Math.min(a, b, c) >= 0;
        if (!inside && zones[at] !== 255) continue;
        const mix = (array, k) => array[v[0] + k] * a + array[v[1] + k] * b + array[v[2] + k] * c;
        const hit = surface.closest(mix(P, 0), mix(P, 1), mix(P, 2), mix(N, 0), mix(N, 1), mix(N, 2));
        if (hit.triangle < 0) continue;
        const [i0, i1, i2] = [0, 1, 2].map((k) => model.index[hit.triangle + k]);
        const w0 = 1 - hit.u - hit.v;
        const su = model.uv[i0 * 2] * w0 + model.uv[i1 * 2] * hit.u + model.uv[i2 * 2] * hit.v;
        const sv = model.uv[i0 * 2 + 1] * w0 + model.uv[i1 * 2 + 1] * hit.u + model.uv[i2 * 2 + 1] * hit.v;
        sample(data, info, su, sv, info.width / size / 4, color, at * 3);
        zones[at] = zoneOf(color[at * 3], color[at * 3 + 1], color[at * 3 + 2], {
          bone: mainBone(model, i0),
          x: mix(P, 0), y: mix(P, 1), z: mix(P, 2),
        });
      }
    }
  }
  return { color, zones };
}

/** Average of four spots, so that lines thinner than a pixel do not turn to dots. */
function sample(data, info, u, v, spread, out, at) {
  const sum = [0, 0, 0];
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    tap(data, info, u + (dx * spread) / info.width, v + (dy * spread) / info.height, sum);
  }
  for (let c = 0; c < 3; c++) out[at + c] = Math.round(sum[c] / 4);
}

function tap(data, { width, height }, u, v, sum) {
  const x = Math.max(0, Math.min(width - 1.001, u * width - 0.5));
  const y = Math.max(0, Math.min(height - 1.001, v * height - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  for (let c = 0; c < 3; c++) {
    const p = (dx, dy) => data[((y0 + dy) * width + x0 + dx) * 3 + c];
    sum[c] += (p(0, 0) * (1 - fx) + p(1, 0) * fx) * (1 - fy) + (p(0, 1) * (1 - fx) + p(1, 1) * fx) * fy;
  }
}

export function mainBone(model, i) {
  let best = 0;
  for (let k = 1; k < 4; k++) if (model.weights[i * 4 + k] > model.weights[i * 4 + best]) best = k;
  return model.joints[i * 4 + best];
}

/** Spread colours into the gaps between islands, so shrunken copies of the texture stay clean. */
export function bleed(color, zones, size, steps) {
  let edge = [];
  for (let i = 0; i < zones.length; i++) if (zones[i] !== 255) edge.push(i);
  for (let s = 0; s < steps; s++) {
    const next = [];
    for (const i of edge) {
      const x = i % size;
      for (const [ok, j] of [[x > 0, i - 1], [x < size - 1, i + 1], [i >= size, i - size], [i < size * (size - 1), i + size]]) {
        if (!ok || zones[j] !== 255) continue;
        zones[j] = zones[i];
        color.copy(color, j * 3, i * 3, i * 3 + 3);
        next.push(j);
      }
    }
    edge = next;
  }
  for (let i = 0; i < zones.length; i++) if (zones[i] === 255) zones[i] = 0;
}

/** Give each pixel the zone most of its neighbours are in, so repainted areas have no speckles. */
export function settle(zones, size) {
  const was = Buffer.from(zones);
  const votes = new Uint8Array(16);
  for (let y = 2; y < size - 2; y++) {
    for (let x = 2; x < size - 2; x++) {
      votes.fill(0);
      let best = was[y * size + x];
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const z = was[(y + j) * size + x + i];
          if (++votes[z] > votes[best]) best = z;
        }
      }
      zones[y * size + x] = best;
    }
  }
}

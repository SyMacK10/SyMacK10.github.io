import sharp from 'sharp';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { mainBone } from './mesh.mjs';

/** Colour of the original texture at each vertex, three bytes each. */
export async function vertexColors(glb, model) {
  const picture = glb.doc.textures[glb.doc.materials[0].pbrMetallicRoughness.baseColorTexture.index].source;
  const { data, info } = await sharp(glb.image(picture)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = model.uv.length / 2;
  const out = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = Math.min(info.width - 1, Math.max(0, Math.floor(model.uv[i * 2] * info.width)));
    const y = Math.min(info.height - 1, Math.max(0, Math.floor(model.uv[i * 2 + 1] * info.height)));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = data[(y * info.width + x) * 3 + c];
  }
  return out;
}

/** Vertices in the same place share a number, whatever their texture coordinates. */
function weld(position) {
  const seen = new Map();
  const out = new Uint32Array(position.length / 3);
  for (let i = 0; i < out.length; i++) {
    const key = `${Math.round(position[i * 3] * 1e5)},${Math.round(position[i * 3 + 1] * 1e5)},${Math.round(position[i * 3 + 2] * 1e5)}`;
    if (!seen.has(key)) seen.set(key, i);
    out[i] = seen.get(key);
  }
  return out;
}

/** For each triangle, how many triangles of its own side it is joined to, and whether they touch the other side. */
function pieces(index, same, side) {
  const parent = new Map();
  const find = (a) => {
    let r = a;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r);
    while (parent.has(a) && parent.get(a) !== r) [a] = [parent.get(a), parent.set(a, r)];
    return r;
  };
  const key = (t, k) => same[index[t * 3 + k]] * 2 + side[t];
  for (let t = 0; t < side.length; t++) {
    const a = find(key(t, 0));
    parent.set(a, a);
    for (const k of [1, 2]) parent.set(find(key(t, k)), a);
  }
  const groups = new Map();
  for (let t = 0; t < side.length; t++) {
    const root = find(key(t, 0));
    const group = groups.get(root) ?? { size: 0, joined: false };
    group.size++;
    group.joined ||= [0, 1, 2].some((k) => parent.has(key(t, k) ^ 1));
    groups.set(root, group);
  }
  return Array.from(side, (_, t) => groups.get(find(key(t, 0))));
}

const SPECK = 1500;

/**
 * Which triangles belong to the head: 1 for the head with its hair, 0 for everything worn below it.
 * `isHead` judges a single vertex; small patches then join whatever surrounds them.
 */
export function divide(model, colors, isHead) {
  const { position: p, index } = model;
  const same = weld(p);
  const head = new Uint8Array(p.length / 3);
  for (let i = 0; i < head.length; i++) {
    head[i] = isHead(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2], { bone: mainBone(model, i), x: p[i * 3], y: p[i * 3 + 1], z: p[i * 3 + 2] }) ? 1 : 0;
  }
  const side = new Uint8Array(index.length / 3);
  for (let t = 0; t < side.length; t++) side[t] = head[index[t * 3]] + head[index[t * 3 + 1]] + head[index[t * 3 + 2]] > 1 ? 1 : 0;
  for (let round = 0; round < 3; round++) {
    const piece = pieces(index, same, side);
    let moved = 0;
    for (let t = 0; t < side.length; t++) {
      if (piece[t].size >= SPECK || !piece[t].joined) continue;
      side[t] ^= 1;
      moved++;
    }
    if (!moved) break;
  }
  return side;
}

/** The same model with only some of its triangles. */
export function keep(model, side, wanted) {
  const index = [];
  for (let t = 0; t < side.length; t++) if (side[t] === wanted) index.push(...model.index.subarray(t * 3, t * 3 + 3));
  return { ...model, index: Uint32Array.from(index) };
}

/**
 * A plain neck, from inside the skull down into the collar, so that a head cut from one set of clothes
 * leaves no gap in another. `flat` is where on the texture its colour is.
 */
export function neckTube(joint, bones, flat) {
  const rings = [
    [0.12, 0.05, 0.052, bones.head], [0.05, 0.052, 0.012, bones.neck], [-0.02, 0.058, 0, bones.neck], [-0.09, 0.085, -0.006, bones.chest],
  ];
  const round = 16;
  const out = { position: [], normal: [], uv: [], index: [], joints: [], weights: [] };
  for (const [up, radius, ahead, b] of rings) {
    for (let i = 0; i <= round; i++) {
      const a = (i / round) * Math.PI * 2;
      const n = new Vector3(Math.sin(a), 0, Math.cos(a));
      out.position.push(joint.x + n.x * radius, joint.y + up, joint.z + ahead * 0.6 + n.z * radius * 1.05);
      out.normal.push(n.x, 0, n.z);
      out.uv.push(...flat);
      out.joints.push(b, 0, 0, 0);
      out.weights.push(1, 0, 0, 0);
    }
  }
  const wide = round + 1;
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < round; i++) {
      const a = r * wide + i;
      out.index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
    }
  }
  return out;
}

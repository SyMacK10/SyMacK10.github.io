import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { readFileSync } from 'node:fs';

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Reads a .glb. Everything it returns is mirrored in x, from glTF's right-handed space to Babylon's left-handed one. */
export class Glb {
  constructor(path) {
    const file = readFileSync(path);
    const length = file.readUInt32LE(12);
    this.doc = JSON.parse(file.subarray(20, 20 + length).toString());
    this.bin = file.subarray(20 + length + 8);
    this.nodes = this.doc.nodes;
    this.parent = new Map(this.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
    this.byName = new Map(this.nodes.map((n, i) => [n.name, i]));
  }

  /** Raw numbers, with normalised integers brought into 0..1. */
  accessor(index) {
    const a = this.doc.accessors[index];
    const view = this.doc.bufferViews[a.bufferView];
    const Type = TYPES[a.componentType];
    const size = SIZES[a.type];
    const stride = view.byteStride ?? Type.BYTES_PER_ELEMENT * size;
    const start = this.bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Type(a.count * size);
    for (let i = 0; i < a.count; i++) {
      const at = start + i * stride;
      out.set(new Type(this.bin.buffer.slice(at, at + size * Type.BYTES_PER_ELEMENT)), i * size);
    }
    if (!a.normalized || Type === Float32Array) return out;
    const top = { 1: 255, 2: 65535 }[Type.BYTES_PER_ELEMENT];
    return Float32Array.from(out, (v) => v / top);
  }

  image(index) {
    const view = this.doc.bufferViews[this.doc.images[index].bufferView];
    const at = view.byteOffset ?? 0;
    return this.bin.subarray(at, at + view.byteLength);
  }

  local(i) {
    const n = this.nodes[i];
    return Matrix.Compose(
      Vector3.FromArray(n.scale ?? [1, 1, 1]),
      flipRotation(n.rotation ?? [0, 0, 0, 1]),
      flipPosition(n.translation ?? [0, 0, 0]),
    );
  }

  /** World matrix of a node's parent, or identity. */
  above(i) {
    const p = this.parent.get(i);
    return p === undefined ? Matrix.Identity() : this.local(p).multiply(this.above(p));
  }
}

export function flipPosition([x, y, z]) {
  return new Vector3(-x, y, z);
}

export function flipRotation([x, y, z, w]) {
  return new Quaternion(x, -y, -z, w).normalize();
}

const MIRROR = Matrix.Scaling(-1, 1, 1);

export function flipMatrix(values, at = 0) {
  return MIRROR.multiply(Matrix.FromArray(values, at)).multiply(MIRROR);
}

import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { built } from '../city/models';

export interface BoneDef {
  name: string;
  parent: number;
  position: number[];
  rotation: number[];
}

interface MeshEntry {
  vertices: number;
  indices: number;
  size: number[];
  position: number;
  normal: number;
  uv: number;
  index: number;
  joints?: number;
  weights?: number;
}

export interface PackManifest {
  fps: number;
  meshes: Record<string, MeshEntry>;
  skeleton: BoneDef[];
  clips: Record<string, { frames: number; rotation: number; hips: number; stride?: number }>;
  swatches: Record<string, number[]>;
  /** For each skin, the average colour of each zone that can be repainted, in the order they are numbered. */
  zones?: Record<string, Record<string, number[]>>;
  /** Width and height of each skin's picture. */
  pictures?: Record<string, number>;
  body?: BodyPlan;
}

/** Sizes for physics, in metres for a character of scale 1. */
export interface BodyPlan {
  /** Bottom and top of the torso above the soles, then its radius. */
  torso: number[];
  /** Length along the bone from its joint, then radius. */
  limbs: Record<string, number[]>;
}

/** The big-headed people in `src/assets`. */
const STOUT: BodyPlan = {
  torso: [0.18, 1.06, 0.24],
  limbs: { head: [0.72, 0.33], upperarm: [0.19, 0.08], lowerarm: [0.3, 0.08], upperleg: [0.18, 0.11], lowerleg: [0.18, 0.11] },
};

/** One animation: a rotation per bone and the hip position, sampled at a fixed rate. */
export interface Clip {
  frames: number;
  duration: number;
  /** Ground speed in m/s at which the feet do not slide, if known. */
  stride: number | undefined;
  /** frames x bones x 4 */
  rotation: Float32Array;
  /** frames x 3 */
  hips: Float32Array;
}

/** Models and animations, unpacked from the output of `tools/bake_assets.py` or `tools/characters/bake.mjs`. */
export class Pack {
  readonly skeleton: readonly BoneDef[];
  readonly fps: number;
  readonly body: BodyPlan;
  readonly zones: Record<string, Record<string, number[]>>;
  readonly pictures: Record<string, number>;
  private readonly clips = new Map<string, Clip>();
  private readonly geometry = new Map<string, VertexData>();

  constructor(
    private readonly manifest: PackManifest,
    private readonly data: ArrayBuffer,
  ) {
    this.skeleton = manifest.skeleton;
    this.fps = manifest.fps;
    this.body = manifest.body ?? STOUT;
    this.zones = manifest.zones ?? {};
    this.pictures = manifest.pictures ?? {};
  }

  has(model: string): boolean {
    return model in this.manifest.meshes || built(model) !== null;
  }

  /** Every model whose name starts with `prefix`, without it. */
  named(prefix: string): string[] {
    return Object.keys(this.manifest.meshes).filter((n) => n.startsWith(prefix)).map((n) => n.slice(prefix.length));
  }

  size(model: string): number[] {
    return this.entry(model).size;
  }

  /** Height of the lowest vertex, so a model can be stood on a floor whatever its origin. */
  bottom(model: string): number {
    const p = this.vertexData(model).positions as Float32Array;
    let y = Infinity;
    for (let i = 1; i < p.length; i += 3) y = Math.min(y, p[i]);
    return y;
  }

  hasClip(name: string): boolean {
    return name in this.manifest.clips;
  }

  clip(name: string): Clip {
    let clip = this.clips.get(name);
    if (!clip) {
      const def = this.manifest.clips[name];
      if (!def) throw new Error(`Unknown clip "${name}"`);
      const raw = new Int16Array(this.data, def.rotation, def.frames * this.skeleton.length * 4);
      clip = {
        frames: def.frames,
        duration: (def.frames - 1) / this.fps,
        stride: def.stride,
        rotation: Float32Array.from(raw, (v) => v / 32767),
        hips: new Float32Array(this.data, def.hips, def.frames * 3),
      };
      this.clips.set(name, clip);
    }
    return clip;
  }

  /** Shared arrays: treat as read-only. */
  vertexData(model: string): VertexData {
    const own = built(model);
    if (own) return own;
    let out = this.geometry.get(model);
    if (!out) {
      const e = this.entry(model);
      out = new VertexData();
      out.positions = new Float32Array(this.data, e.position, e.vertices * 3).slice();
      out.normals = Float32Array.from(new Int8Array(this.data, e.normal, e.vertices * 3), (v) => v / 127);
      // The atlas is stored top row first; textures are read bottom row first.
      out.uvs = Float32Array.from(new Uint16Array(this.data, e.uv, e.vertices * 2), (v, i) =>
        i % 2 ? 1 - v / 65535 : v / 65535,
      );
      out.indices = new Uint16Array(this.data, e.index, e.indices).slice();
      if (e.joints !== undefined && e.weights !== undefined) {
        out.matricesIndices = Float32Array.from(new Uint8Array(this.data, e.joints, e.vertices * 4));
        const w = Float32Array.from(new Uint8Array(this.data, e.weights, e.vertices * 4), (v) => v / 255);
        for (let i = 0; i < w.length; i += 4) {
          const sum = w[i] + w[i + 1] + w[i + 2] + w[i + 3];
          for (let k = 0; k < 4; k++) w[i + k] /= sum;
        }
        out.matricesWeights = w;
      }
      this.geometry.set(model, out);
    }
    return out;
  }

  private entry(model: string): MeshEntry {
    const e = this.manifest.meshes[model];
    if (!e) throw new Error(`Unknown model "${model}"`);
    return e;
  }
}

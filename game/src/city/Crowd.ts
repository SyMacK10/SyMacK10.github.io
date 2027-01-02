import { BakedVertexAnimationManager } from '@babylonjs/core/BakedVertexAnimation/bakedVertexAnimationManager';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Cast } from '../assets/Cast';
import type { Materials } from '../render/Materials';
import { COUNT, type Gait, type Walker } from './Walkers';

/** Which animation each gait is, and how much of it is kept. */
const CLIPS: Record<Gait, { clip: string; frames: number }> = {
  walk: { clip: 'walk', frames: Infinity },
  run: { clip: 'run', frames: Infinity },
  idle: { clip: 'idle', frames: 150 },
};
/** Ground covered each second, for clips that do not say. */
const STRIDE: Record<Gait, number> = { walk: 1.7, run: 5.2, idle: 1 };
/** Nearer than this they are drawn in full. */
const NEAR = 16;
/** The same six people again and again would show. */
const TINTS = [[1, 1, 1], [0.66, 0.7, 0.8], [0.86, 0.74, 0.62], [0.6, 0.6, 0.6], [0.95, 0.9, 0.78], [0.7, 0.82, 0.76], [0.82, 0.68, 0.7]].map((c) => [...c, 1]);
const PEOPLE = ['layla', 'daniel', 'earl', 'boleslaw', 'dario', 'valeria'];

const NOBODY = { x: 0, z: 0, y: 0, yaw: 0, size: 0, look: 0 };

interface Kind {
  near: Batch;
  far: Batch;
}

/** Everyone with the same body, in one go. */
class Batch {
  count = 0;
  private readonly matrices: Float32Array;
  private readonly moments: Float32Array;
  private readonly tints: Float32Array;

  constructor(
    readonly mesh: Mesh,
    readonly room: number,
  ) {
    this.matrices = new Float32Array(room * 16);
    this.moments = new Float32Array(room * 4);
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.thinInstanceSetBuffer('bakedVertexAnimationSettingsInstanced', this.moments, 4, false);
    this.tints = new Float32Array(room * 4).fill(1);
    mesh.thinInstanceSetBuffer('color', this.tints, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.setEnabled(false);
  }

  add(w: Pick<Walker, 'x' | 'y' | 'z' | 'yaw' | 'size' | 'look'>, [start, end, frame]: readonly [number, number, number]): void {
    if (this.count === this.room) return;
    const i = this.count++;
    const m = this.matrices;
    const [c, s] = [Math.cos(w.yaw) * w.size, Math.sin(w.yaw) * w.size];
    m.set([c, 0, -s, 0, 0, w.size, 0, 0, s, 0, c, 0, w.x, w.y, w.z, 1], i * 16);
    this.moments.set([start, end, frame, 0], i * 4);
    this.tints.set(TINTS[(w.look * 5) % TINTS.length], i * 4);
  }

  flush(): void {
    this.mesh.thinInstanceCount = this.count;
    this.mesh.setEnabled(this.count > 0);
    if (this.count > 0) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('bakedVertexAnimationSettingsInstanced');
      this.mesh.thinInstanceBufferUpdated('color');
    }
    this.count = 0;
  }
}

/** Draws any number of people with a handful of calls: their movements are looked up in a texture by the graphics card. */
export class Crowd {
  readonly meshes: Mesh[] = [];
  /** Those near enough for a shadow. */
  readonly casters: Mesh[] = [];
  private readonly kinds: Kind[];
  private readonly skeleton: Skeleton;
  private readonly moves: RawTexture;
  private readonly manager: BakedVertexAnimationManager;
  private readonly spans = {} as Record<Gait, { start: number; end: number; seconds: number; stride: number }>;
  private readonly fps: number;

  constructor(
    private readonly scene: Scene,
    cast: Cast,
    materials: Materials,
    count = COUNT,
  ) {
    this.fps = cast.pack.fps;
    this.skeleton = new Skeleton('crowd', 'crowd', scene);
    for (const def of cast.pack.skeleton) {
      const parent = def.parent < 0 ? null : this.skeleton.bones[def.parent];
      new Bone(def.name, this.skeleton, parent, Matrix.Compose(Vector3.One(), Quaternion.FromArray(def.rotation), Vector3.FromArray(def.position)));
    }
    this.moves = this.bake(cast);
    this.manager = new BakedVertexAnimationManager(scene);
    this.manager.texture = this.moves;
    const body = (model: string, name = model) => {
      const mesh = new Mesh(name, scene);
      const data = new VertexData();
      const { positions, normals, uvs, indices, matricesIndices, matricesWeights } = cast.geometry(model);
      Object.assign(data, { positions, normals, uvs, indices, matricesIndices, matricesWeights });
      data.applyToMesh(mesh);
      mesh.material = materials.palette(`${name}-mat`, model, cast.look(model) ? model : undefined);
      mesh.skeleton = this.skeleton;
      mesh.numBoneInfluencers = 4;
      mesh.bakedVertexAnimationManager = this.manager;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.receiveShadows = true;
      this.meshes.push(mesh);
      return new Batch(mesh, count);
    };
    const people = PEOPLE.filter((p) => cast.pack.has(`walker-${p}`) && cast.look(`walker-${p}`));
    // Without the downloaded people, whoever is there walks the streets.
    this.kinds = people.length > 0 ? people.map((p) => ({ near: body(`walker-${p}`), far: body(`far-walker-${p}`) })) : [{ near: body('hero', 'walker'), far: body('hero', 'far-walker') }];
    this.casters = this.kinds.map((k) => k.near.mesh);
  }

  update(walkers: readonly Walker[], eye: Vector3): void {
    for (const w of walkers) {
      const { near, far } = this.kinds[w.look % this.kinds.length];
      const { start, end, seconds, stride } = this.spans[w.gait];
      const close = (w.x - eye.x) ** 2 + (w.z - eye.z) ** 2 < NEAR * NEAR;
      // Steps match the ground they cover.
      const frame = ((w.phase / (w.gait === 'idle' ? 1 : stride * w.size)) % seconds) * this.fps;
      (close ? near : far).add(w, [start, end, frame]);
    }
    for (const k of this.kinds) {
      k.near.flush();
      k.far.flush();
    }
  }

  /** One of everybody, too small to see. */
  rehearse(): void {
    for (const { near, far } of this.kinds) {
      near.add(NOBODY, [0, 0, 0]);
      far.add(NOBODY, [0, 0, 0]);
      near.flush();
      far.flush();
    }
  }

  hide(): void {
    this.update([], Vector3.Zero());
  }

  /** One row for each moment, four pixels for each bone: how it has moved from where the model was made. */
  private bake(cast: Cast): RawTexture {
    const { rig, pack } = cast;
    const undo = rig.solve(rig.rest()).map(({ position, rotation }) => Matrix.Compose(Vector3.One(), rotation, position).invert());
    const rows: Float32Array[] = [];
    const pose = rig.createPose();
    const m = new Matrix();
    for (const [gait, { clip: name, frames }] of Object.entries(CLIPS) as [Gait, (typeof CLIPS)[Gait]][]) {
      const clip = pack.clip(name);
      const n = Math.min(clip.frames - 1, frames);
      const start = rows.length;
      for (let f = 0; f < n; f++) {
        rig.sample(clip, f / pack.fps, true, pose);
        const row = new Float32Array((rig.count + 1) * 16);
        rig.solve(pose).forEach(({ position, rotation }, b) => {
          undo[b].multiplyToRef(Matrix.Compose(Vector3.One(), rotation, position), m);
          m.copyToArray(row, b * 16);
        });
        rows.push(row);
      }
      this.spans[gait] = { start, end: rows.length - 1, seconds: n / pack.fps, stride: clip.stride || STRIDE[gait] };
    }
    const width = (rig.count + 1) * 4;
    const all = new Float32Array(rows.length * width * 4);
    rows.forEach((row, i) => all.set(row, i * width * 4));
    return new RawTexture(all, width, rows.length, Constants.TEXTUREFORMAT_RGBA, this.scene, false, false, Texture.NEAREST_SAMPLINGMODE, Constants.TEXTURETYPE_FLOAT);
  }
}

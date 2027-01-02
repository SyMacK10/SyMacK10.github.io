import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { Animator } from '../anim/Animator';
import type { Pose, Rig } from '../anim/Rig';
import type { Cast } from '../assets/Cast';
import { inflate, shine, type Materials } from '../render/Materials';
import type { BodyView, OutlineState } from './BodyView';

const hulls = new WeakMap<VertexData, Float32Array>();

function hullOf(data: VertexData): Float32Array {
  let out = hulls.get(data);
  if (!out) hulls.set(data, (out = inflate(data)));
  return out;
}

function skinned(scene: Scene, name: string, data: VertexData, positions = data.positions): Mesh {
  const mesh = new Mesh(name, scene);
  fill(mesh, data, positions);
  mesh.isPickable = false;
  return mesh;
}

function fill(mesh: Mesh, data: VertexData, positions = data.positions): void {
  const copy = new VertexData();
  Object.assign(copy, {
    positions,
    normals: data.normals,
    uvs: data.uvs,
    indices: data.indices,
    matricesIndices: data.matricesIndices,
    matricesWeights: data.matricesWeights,
  });
  copy.applyToMesh(mesh);
}

const scale = Vector3.One();
const rotation = new Quaternion();
const position = new Vector3();
const local = new Matrix();

/** An animated person: one skinned mesh, posed every frame by its animator or by a ragdoll. */
export class CharacterView implements BodyView {
  readonly mesh: TransformNode;
  readonly skin: Mesh;
  readonly animator: Animator;
  readonly rig: Rig;
  private readonly skeleton: Skeleton;
  private readonly material: PBRMaterial;
  /** The texture this model has to itself, if it has one. */
  private readonly texture: string | undefined;
  private size = 1;
  private hull: Mesh | null = null;
  private ghost: Mesh | null = null;
  private ghostMaterial: PBRMaterial | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly cast: Cast,
    private readonly materials: Materials,
    private readonly model: string,
    private readonly recycle?: (view: CharacterView) => void,
  ) {
    this.rig = cast.rig;
    this.mesh = new TransformNode(model, scene);
    this.mesh.rotationQuaternion = Quaternion.Identity();
    this.skeleton = this.bones(`${model}-bones`);
    this.texture = cast.look(model) ? model : undefined;
    this.material = materials.palette(`${model}-mat`, model, this.texture);
    this.skin = this.attach(skinned(scene, `${model}-skin`, cast.geometry(model)), this.material);
    this.animator = new Animator(this.rig, this.rig.below('spine'));
    this.applyPose(this.animator.pose);
  }

  /** A set of bones of its own, as the body was made. */
  bones(name: string): Skeleton {
    const skeleton = new Skeleton(name, name, this.scene);
    for (const def of this.cast.pack.skeleton) {
      const parent = def.parent < 0 ? null : skeleton.bones[def.parent];
      const m = Matrix.Compose(Vector3.One(), Quaternion.FromArray(def.rotation), Vector3.FromArray(def.position));
      new Bone(def.name, skeleton, parent, m);
    }
    return skeleton;
  }

  /** `feet` is how far the soles are below the node. */
  place(at: Vector3, size: number, feet: number): void {
    this.mesh.setEnabled(true);
    this.mesh.position.copyFrom(at);
    this.mesh.rotationQuaternion?.set(0, 0, 0, 1);
    this.size = size;
    for (const m of this.layers()) {
      m.position.set(0, -feet, 0);
      m.scaling.setAll(size * this.cast.height(this.model));
    }
  }

  /** Take on a change of head, outfit, build or height. Colours are the material's business. */
  restyle(): void {
    const data = this.cast.geometry(this.model);
    for (const m of this.layers()) {
      const positions = m === this.hull ? hullOf(data) : data.positions;
      if (m.getTotalVertices() === positions?.length! / 3) m.setVerticesData(VertexBuffer.PositionKind, positions!);
      else fill(m, data, positions);
      m.scaling.setAll(this.size * this.cast.height(this.model));
    }
  }

  applyPose(pose: Pose): void {
    this.cast.pack.skeleton.forEach((def, i) => {
      rotation.set(pose.rotation[i * 4], pose.rotation[i * 4 + 1], pose.rotation[i * 4 + 2], pose.rotation[i * 4 + 3]);
      const p = def.parent < 0 ? pose.hips : def.position;
      Matrix.ComposeToRef(scale, rotation, position.set(p[0], p[1], p[2]), local);
      this.skeleton.bones[i].updateMatrix(local, false, true);
    });
  }

  setTint(tint: Color3, amount: number): void {
    shine(this.material, tint, amount);
  }

  setOutline(state: OutlineState): void {
    if (state === 'none') {
      this.hull?.setEnabled(false);
      return;
    }
    this.hull ??= this.attach(
      skinned(this.scene, `${this.model}-hull`, this.cast.geometry(this.model), hullOf(this.cast.geometry(this.model))),
      this.materials.outline(state),
    );
    this.hull.material = this.materials.outline(state);
    this.hull.setEnabled(true);
  }

  setAlpha(alpha: number): void {
    const solid = alpha >= 0.995;
    if (solid && !this.ghost) return;
    if (!solid) this.ghost ??= this.haunt();
    this.skin.isVisible = solid;
    if (this.ghostMaterial) this.ghostMaterial.alpha = alpha;
    this.ghost?.setEnabled(!solid && alpha > 0.02);
  }

  /** Have every layer there, so that none has to be made in the middle of a fight. */
  rehearse(outline: OutlineState): void {
    this.setOutline(outline);
    this.setOutline('none');
    this.ghost ??= this.haunt();
    this.ghost.setEnabled(false);
  }

  private haunt(): Mesh {
    this.ghostMaterial = this.materials.ghost(`${this.model}-ghost`, this.model, this.texture);
    return this.attach(skinned(this.scene, `${this.model}-ghost`, this.cast.geometry(this.model)), this.ghostMaterial);
  }

  dispose(): void {
    this.setOutline('none');
    this.setAlpha(1);
    this.setTint(Color3.Black(), 0);
    this.mesh.setEnabled(false);
    this.recycle?.(this);
  }

  private layers(): Mesh[] {
    return [this.skin, this.hull, this.ghost].filter((m) => m !== null);
  }

  private attach(mesh: Mesh, material: Material): Mesh {
    mesh.parent = this.mesh;
    mesh.skeleton = this.skeleton;
    mesh.material = material;
    if (this.skin) {
      mesh.position.copyFrom(this.skin.position);
      mesh.scaling.copyFrom(this.skin.scaling);
    }
    return mesh;
  }
}

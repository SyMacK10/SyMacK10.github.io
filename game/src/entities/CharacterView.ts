import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { Animator } from '../anim/Animator';
import { Rig, type Pose } from '../anim/Rig';
import type { Pack } from '../assets/Pack';
import { inflate, type Materials } from '../render/Materials';
import type { BodyView, OutlineState } from './BodyView';

const hulls = new WeakMap<Pack, Map<string, Float32Array>>();
const rigs = new WeakMap<Pack, Rig>();

export function rigOf(pack: Pack): Rig {
  let rig = rigs.get(pack);
  if (!rig) rigs.set(pack, (rig = new Rig(pack)));
  return rig;
}

function hullPositions(pack: Pack, model: string): Float32Array {
  let byModel = hulls.get(pack);
  if (!byModel) hulls.set(pack, (byModel = new Map()));
  let out = byModel.get(model);
  if (!out) byModel.set(model, (out = inflate(pack.vertexData(model))));
  return out;
}

function skinned(scene: Scene, name: string, data: VertexData, positions = data.positions): Mesh {
  const mesh = new Mesh(name, scene);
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
  mesh.isPickable = false;
  return mesh;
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
  private readonly material: StandardMaterial;
  private hull: Mesh | null = null;
  private ghost: Mesh | null = null;
  private ghostMaterial: StandardMaterial | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly pack: Pack,
    private readonly materials: Materials,
    private readonly model: string,
    private readonly recycle?: (view: CharacterView) => void,
  ) {
    this.rig = rigOf(pack);
    this.mesh = new TransformNode(model, scene);
    this.mesh.rotationQuaternion = Quaternion.Identity();
    this.skeleton = new Skeleton(`${model}-bones`, model, scene);
    for (const def of pack.skeleton) {
      const parent = def.parent < 0 ? null : this.skeleton.bones[def.parent];
      const m = Matrix.Compose(Vector3.One(), Quaternion.FromArray(def.rotation), Vector3.FromArray(def.position));
      new Bone(def.name, this.skeleton, parent, m);
    }
    this.material = materials.palette(`${model}-mat`);
    this.skin = this.attach(skinned(scene, `${model}-skin`, pack.vertexData(model)), this.material);
    this.animator = new Animator(this.rig, this.rig.below('spine'));
    this.applyPose(this.animator.pose);
  }

  /** `feet` is how far the soles are below the node. */
  place(at: Vector3, size: number, feet: number): void {
    this.mesh.setEnabled(true);
    this.mesh.position.copyFrom(at);
    this.mesh.rotationQuaternion?.set(0, 0, 0, 1);
    for (const m of [this.skin, this.hull, this.ghost]) {
      if (!m) continue;
      m.position.set(0, -feet, 0);
      m.scaling.setAll(size);
    }
  }

  applyPose(pose: Pose): void {
    this.pack.skeleton.forEach((def, i) => {
      rotation.set(pose.rotation[i * 4], pose.rotation[i * 4 + 1], pose.rotation[i * 4 + 2], pose.rotation[i * 4 + 3]);
      const p = def.parent < 0 ? pose.hips : def.position;
      Matrix.ComposeToRef(scale, rotation, position.set(p[0], p[1], p[2]), local);
      this.skeleton.bones[i].updateMatrix(local, false, true);
    });
  }

  setTint(tint: Color3, amount: number): void {
    this.material.emissiveColor.set(tint.r * amount, tint.g * amount, tint.b * amount);
  }

  setOutline(state: OutlineState): void {
    if (state === 'none') {
      this.hull?.setEnabled(false);
      return;
    }
    this.hull ??= this.attach(
      skinned(this.scene, `${this.model}-hull`, this.pack.vertexData(this.model), hullPositions(this.pack, this.model)),
      this.materials.outline(state),
    );
    this.hull.material = this.materials.outline(state);
    this.hull.setEnabled(true);
  }

  setAlpha(alpha: number): void {
    const solid = alpha >= 0.995;
    if (solid && !this.ghost) return;
    if (!solid && !this.ghost) {
      this.ghostMaterial = this.materials.ghost(`${this.model}-ghost`);
      this.ghost = this.attach(
        skinned(this.scene, `${this.model}-ghost`, this.pack.vertexData(this.model)),
        this.ghostMaterial,
      );
    }
    this.skin.isVisible = solid;
    if (this.ghostMaterial) this.ghostMaterial.alpha = alpha;
    this.ghost?.setEnabled(!solid && alpha > 0.02);
  }

  dispose(): void {
    this.setOutline('none');
    this.setAlpha(1);
    this.setTint(Color3.Black(), 0);
    this.mesh.setEnabled(false);
    this.recycle?.(this);
  }

  private attach(mesh: Mesh, material: StandardMaterial): Mesh {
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

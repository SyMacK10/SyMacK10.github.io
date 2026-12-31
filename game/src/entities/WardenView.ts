import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { clamp } from '../core/math';
import { inflate } from '../render/Materials';
import type { BodyView, OutlineState } from './BodyView';
import type { ViewFactory } from './EntityView';

const HIP_WIDTH = 1.35;
const HIP_HEIGHT = 4.3;

interface Leg {
  hip: TransformNode;
  knee: TransformNode;
  side: number;
}

/** The mech: one hull, two guns and two legs that are posed by arithmetic rather than by clips. */
export class WardenView implements BodyView {
  readonly mesh: TransformNode;
  readonly casters: AbstractMesh[] = [];
  private readonly torso: TransformNode;
  private readonly material: StandardMaterial;
  private readonly hull: Mesh;
  private readonly legs: Leg[] = [];
  private readonly thigh: number;
  private readonly shin: number;

  /** `half` is the distance from the node down to the ground. */
  constructor(
    private readonly views: ViewFactory,
    position: Vector3,
    private readonly half: number,
  ) {
    const { scene, materials, pack } = views;
    this.mesh = new TransformNode('warden', scene);
    this.mesh.position.copyFrom(position);
    this.material = materials.palette('warden-mat');
    this.torso = new TransformNode('warden-torso', scene);
    this.torso.parent = this.mesh;
    this.thigh = -pack.bottom('warden_thigh');
    this.shin = -pack.bottom('warden_shin');
    this.part('warden_body', this.torso, new Vector3(0, 1.3, 0));
    for (const side of [-1, 1]) {
      this.part('warden_gun', this.torso, new Vector3(side * 2.35, 1.2, 0.3));
      const hip = new TransformNode('warden-hip', scene);
      hip.parent = this.torso;
      hip.position.set(side * HIP_WIDTH, 0, 0);
      const knee = new TransformNode('warden-knee', scene);
      knee.parent = hip;
      knee.position.y = -this.thigh;
      this.part('warden_thigh', hip, Vector3.Zero());
      this.part('warden_shin', knee, Vector3.Zero());
      this.legs.push({ hip, knee, side });
    }
    const data = pack.vertexData('warden_body');
    this.hull = this.build('warden-hull', data, inflate(data));
    this.hull.parent = this.torso;
    this.hull.position.set(0, 1.3, 0);
    this.hull.setEnabled(false);
    this.pose(0, 0, 0);
  }

  /** `phase` runs through one stride per turn; `stride` is 0 standing, 1 walking; `lift` raises the right foot; `sink` bends both knees. */
  pose(phase: number, stride: number, lift: number, sink = 0): void {
    const bob = Math.abs(Math.sin(phase)) * 0.22 * stride;
    this.torso.position.y = HIP_HEIGHT - this.half - 0.15 + bob - sink;
    this.torso.rotation.z = Math.sin(phase) * 0.04 * stride;
    for (const { hip, knee, side } of this.legs) {
      const p = phase + (side > 0 ? 0 : Math.PI);
      const raise = side > 0 ? lift : 0;
      const z = Math.sin(p) * 1.25 * stride + raise * 0.9;
      const y = Math.max(0, Math.cos(p)) * 0.8 * stride + raise * 1.9;
      this.place(hip, knee, z, this.torso.position.y + this.half - y);
    }
  }

  setTint(tint: Color3, amount: number): void {
    this.material.emissiveColor.set(tint.r * amount, tint.g * amount, tint.b * amount);
  }

  setOutline(state: OutlineState): void {
    this.hull.setEnabled(state !== 'none');
    if (state !== 'none') this.hull.material = this.views.materials.outline(state);
  }

  setAlpha(): void {}

  dispose(): void {
    this.mesh.dispose(false);
    this.material.dispose();
  }

  /** Two bones reaching for a foot `drop` below and `z` ahead of the hip, knee to the front. */
  private place(hip: TransformNode, knee: TransformNode, z: number, drop: number): void {
    const a = this.thigh;
    const b = this.shin;
    const d = clamp(Math.hypot(z, drop), Math.abs(a - b) + 0.01, a + b - 0.01);
    const inner = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const bend = Math.PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
    // Positive x turns the hanging leg backwards.
    hip.rotation.x = -(Math.atan2(z, drop) + inner);
    knee.rotation.x = bend;
  }

  private part(model: string, parent: TransformNode, at: Vector3): void {
    const mesh = this.build(model, this.views.pack.vertexData(model));
    mesh.parent = parent;
    mesh.position.copyFrom(at);
    mesh.material = this.material;
    this.casters.push(mesh);
    this.views.onCaster?.(mesh);
  }

  private build(name: string, data: VertexData, positions = data.positions): Mesh {
    const mesh = new Mesh(name, this.views.scene);
    const copy = new VertexData();
    copy.positions = positions;
    copy.normals = data.normals;
    copy.uvs = data.uvs;
    copy.indices = data.indices;
    copy.applyToMesh(mesh);
    mesh.isPickable = false;
    return mesh;
  }
}

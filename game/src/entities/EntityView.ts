import '@babylonjs/core/Meshes/instancedMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { clamp } from '../core/math';

export type VisualPart =
  | { kind: 'box'; size: number[]; offset: number[]; shade?: number }
  | { kind: 'capsule'; radius: number; height: number; shade?: number };

const OUTLINE_WIDTH = 0.045;

function buildPart(scene: Scene, part: VisualPart, grow: number): Mesh {
  let mesh: Mesh;
  if (part.kind === 'box') {
    const [w, h, d] = part.size;
    mesh = CreateBox('part', { width: w + grow * 2, height: h + grow * 2, depth: d + grow * 2 }, scene);
    mesh.position.set(part.offset[0], part.offset[1], part.offset[2]);
  } else {
    mesh = CreateCapsule(
      'part',
      { radius: part.radius + grow, height: part.height + grow * 2, tessellation: 16, capSubdivisions: 5 },
      scene,
    );
  }
  // Shade is looked up in a grey ramp: the per-instance colour replaces vertex colours.
  const shade = clamp(part.shade ?? 1, 0.01, 0.99);
  const uvs = new Float32Array(mesh.getTotalVertices() * 2);
  for (let i = 0; i < uvs.length; i += 2) uvs.set([shade, 0.5], i);
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
  return mesh;
}

function createShadeRamp(scene: Scene): RawTexture {
  const size = 64;
  const data = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const v = Math.round((i / (size - 1)) * 255);
    data.set([v, v, v, 255], i * 4);
  }
  return RawTexture.CreateRGBATexture(data, size, 1, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
}

function build(scene: Scene, name: string, parts: readonly VisualPart[], grow = 0): Mesh {
  const mesh = Mesh.MergeMeshes(
    parts.map((p) => buildPart(scene, p, grow)),
    true,
    true,
  );
  if (!mesh) throw new Error(`No geometry for ${name}`);
  mesh.name = name;
  mesh.isPickable = false;
  return mesh;
}

/** Shared geometry for one kind of body. Every body of the kind is an instance of `source`. */
export class Archetype {
  readonly source: Mesh;
  private readonly hull: Mesh;
  private readonly ghost: Mesh;
  private readonly ghostMaterial: StandardMaterial;

  constructor(
    scene: Scene,
    name: string,
    parts: readonly VisualPart[],
    readonly color: Color3,
    shadeRamp: BaseTexture,
  ) {
    const material = new StandardMaterial(`${name}-mat`, scene);
    material.specularColor = Color3.Black();
    material.diffuseTexture = shadeRamp;
    this.source = build(scene, `${name}-source`, parts);
    this.source.material = material;
    this.source.registerInstancedBuffer('color', 4);
    this.source.instancedBuffers.color = new Color4(1, 1, 1, 1);
    this.source.isVisible = false;

    this.ghostMaterial = new StandardMaterial(`${name}-ghost`, scene);
    this.ghostMaterial.specularColor = Color3.Black();
    this.ghostMaterial.diffuseColor = color;
    this.ghostMaterial.diffuseTexture = shadeRamp;
    this.ghostMaterial.transparencyMode = Material.MATERIAL_ALPHABLEND;
    // Write depth so overlapping parts of one body do not show through each other.
    this.ghostMaterial.needDepthPrePass = true;
    this.ghost = build(scene, `${name}-ghost`, parts);
    this.ghost.material = this.ghostMaterial;
    this.ghost.setEnabled(false);

    this.hull = build(scene, `${name}-hull`, parts, OUTLINE_WIDTH);
    this.hull.setEnabled(false);
  }

  createInstance(name: string): InstancedMesh {
    const instance = this.source.createInstance(name);
    instance.isPickable = false;
    instance.instancedBuffers.color = new Color4(this.color.r, this.color.g, this.color.b, 1);
    return instance;
  }

  showHull(node: TransformNode | null, material: Material | null): void {
    this.hull.parent = node;
    if (material) this.hull.material = material;
    this.hull.setEnabled(node !== null);
  }

  showGhost(node: TransformNode | null, alpha: number): void {
    this.ghost.parent = node;
    this.ghostMaterial.alpha = alpha;
    this.ghost.setEnabled(node !== null);
  }

}

/** Creates bodies' visuals and tells the renderer which meshes cast shadows. */
export class ViewFactory {
  onCaster: ((mesh: AbstractMesh) => void) | undefined;
  private readonly archetypes = new Map<string, Archetype>();
  private outlineMaterials: { ready: StandardMaterial; heavy: StandardMaterial } | undefined;

  private readonly shadeRamp: RawTexture;

  constructor(readonly scene: Scene) {
    this.shadeRamp = createShadeRamp(scene);
  }

  archetype(name: string, parts: readonly VisualPart[], color: number[]): Archetype {
    let found = this.archetypes.get(name);
    if (!found) {
      found = new Archetype(this.scene, name, parts, new Color3(color[0], color[1], color[2]), this.shadeRamp);
      this.archetypes.set(name, found);
    }
    return found;
  }

  outlineMaterial(canLift: boolean): Material {
    this.outlineMaterials ??= {
      ready: this.createOutline('outline', new Color3(1, 0.85, 0.2), 1),
      heavy: this.createOutline('outline-heavy', new Color3(0.55, 0.55, 0.6), 0.55),
    };
    return canLift ? this.outlineMaterials.ready : this.outlineMaterials.heavy;
  }

  private createOutline(name: string, color: Color3, alpha: number): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.disableLighting = true;
    m.emissiveColor = color;
    m.alpha = alpha;
    // Inverted hull: draw only the far side of the enlarged shape, leaving a rim.
    m.sideOrientation = Material.ClockWiseSideOrientation;
    m.backFaceCulling = true;
    return m;
  }
}

/** One body's look: tint, outline and see-through state. */
export class EntityView {
  readonly mesh: InstancedMesh;
  private readonly base: Color3;
  private outlined = false;
  private ghosted = false;

  constructor(
    private readonly factory: ViewFactory,
    private readonly archetype: Archetype,
    name: string,
    position: Vector3,
  ) {
    this.base = archetype.color;
    this.mesh = archetype.createInstance(name);
    this.mesh.position.copyFrom(position);
    factory.onCaster?.(this.mesh);
  }

  /** Blend from the base colour towards `tint`. */
  setTint(tint: Color3, amount: number): void {
    const c = this.mesh.instancedBuffers.color as Color4;
    c.r = this.base.r + (tint.r - this.base.r) * amount;
    c.g = this.base.g + (tint.g - this.base.g) * amount;
    c.b = this.base.b + (tint.b - this.base.b) * amount;
  }

  setOutline(state: 'none' | 'ready' | 'heavy'): void {
    if (state === 'none') {
      if (this.outlined) this.archetype.showHull(null, null);
      this.outlined = false;
      return;
    }
    this.outlined = true;
    this.archetype.showHull(this.mesh, this.factory.outlineMaterial(state === 'ready'));
  }

  setAlpha(alpha: number): void {
    const ghost = alpha < 0.995;
    if (!ghost && !this.ghosted) return;
    this.ghosted = ghost;
    this.mesh.isVisible = !ghost;
    this.archetype.showGhost(ghost ? this.mesh : null, alpha);
  }

  dispose(): void {
    // Detach shared meshes first; disposing the instance would take its children with it.
    this.setOutline('none');
    this.setAlpha(1);
    this.mesh.dispose();
  }
}

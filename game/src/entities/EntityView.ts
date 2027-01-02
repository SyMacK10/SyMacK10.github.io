import '@babylonjs/core/Meshes/instancedMesh';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';
import type { Cast } from '../assets/Cast';
import type { Pack } from '../assets/Pack';
import { COAT } from '../city/Painted';
import { inflate, type Materials } from '../render/Materials';
import type { BodyView, OutlineState } from './BodyView';
import { CharacterView } from './CharacterView';

export interface ModelDef {
  model: string;
  scale?: number;
  tint?: number[];
}

function buildMesh(scene: Scene, name: string, data: VertexData, positions = data.positions): Mesh {
  const mesh = new Mesh(name, scene);
  const copy = new VertexData();
  copy.positions = positions;
  copy.normals = data.normals;
  copy.uvs = data.uvs;
  copy.indices = data.indices;
  copy.colors = data.colors;
  copy.uvs2 = data.uvs2;
  copy.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

/** Shared geometry for one kind of prop. Every prop of the kind is an instance of `source`. */
export class Archetype {
  readonly source: Mesh;
  readonly color: Color3;
  /** Which of its buffers holds each instance's colour. */
  readonly kind: string;
  private readonly hull: Mesh;
  private readonly ghost: Mesh;
  private readonly ghostMaterial: PBRMaterial;

  constructor(
    scene: Scene,
    private readonly materials: Materials,
    name: string,
    base: VertexData,
    def: ModelDef,
  ) {
    const [r, g, b] = def.tint ?? [1, 1, 1];
    this.color = new Color3(r, g, b).toLinearSpace();
    const data = base.clone();
    if (def.scale) data.transform(Matrix.Scaling(def.scale, def.scale, def.scale));
    this.source = buildMesh(scene, `${name}-source`, data);
    // Made in code: it brings its own colours.
    const own = Boolean(data.colors);
    this.source.material = own ? materials.plain(`${name}-mat`) : materials.palette(`${name}-mat`, def.model);
    this.kind = own ? COAT : 'color';
    this.source.registerInstancedBuffer(this.kind, 4);
    this.source.instancedBuffers[this.kind] = new Color4(1, 1, 1, 1);
    this.source.isVisible = false;

    this.ghostMaterial = own ? materials.seeThrough(materials.plain(`${name}-ghost`)) : materials.ghost(`${name}-ghost`, def.model);
    if (!own) this.ghostMaterial.albedoColor = this.color;
    this.ghost = buildMesh(scene, `${name}-ghost`, data);
    this.ghost.material = this.ghostMaterial;
    this.ghost.setEnabled(false);

    this.hull = buildMesh(scene, `${name}-hull`, data, inflate(data));
    this.hull.setEnabled(false);
  }

  createInstance(name: string): InstancedMesh {
    const instance = this.source.createInstance(name);
    instance.isPickable = false;
    instance.instancedBuffers[this.kind] = new Color4(this.color.r, this.color.g, this.color.b, 1);
    return instance;
  }

  showHull(node: TransformNode | null, state: OutlineState): void {
    this.hull.parent = node;
    if (state !== 'none') this.hull.material = this.materials.outline(state);
    this.hull.setEnabled(node !== null && state !== 'none');
  }

  rehearse(outline: Exclude<OutlineState, 'none'>): void {
    this.hull.material = this.materials.outline(outline);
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
  private readonly idle = new Map<string, CharacterView[]>();

  constructor(
    readonly scene: Scene,
    readonly pack: Pack,
    readonly cast: Cast,
    readonly materials: Materials,
  ) {}

  /** One of each enemy and of each look that it may have: solid, see-through and outlined. Kept for when they are needed. */
  rehearse(enemies: Record<string, { model: string; scale: number }>, at: Vector3): void {
    const people = new Set<string>();
    for (const [type, { model, scale }] of Object.entries(enemies)) {
      if (this.cast.pack.has(model)) for (const look of this.cast.picks(model)) people.add(look);
      if (!this.archetypes.has(type) && model === 'drone') this.prop(type, { model, scale }, at).dispose();
    }
    // One outline is solid and the others let something through, which the card tells apart.
    let i = 0;
    const outline = () => (i++ % 2 === 0 ? 'ready' : 'held');
    for (const model of people) {
      const view = this.character(model, 1, 0, at);
      view.rehearse(outline());
      view.dispose();
    }
    for (const archetype of this.archetypes.values()) archetype.rehearse(outline());
  }

  prop(name: string, def: ModelDef, position: Vector3): EntityView {
    let archetype = this.archetypes.get(name);
    if (!archetype) {
      archetype = new Archetype(this.scene, this.materials, name, this.pack.vertexData(def.model), def);
      this.archetypes.set(name, archetype);
    }
    return new EntityView(this, archetype, name, position);
  }

  /** Characters are costly to build, so finished ones are kept for the next of their kind. */
  character(model: string, scale: number, feet: number, position: Vector3): CharacterView {
    const spare = this.idle.get(model)?.pop();
    const view =
      spare ??
      new CharacterView(this.scene, this.cast, this.materials, model, (v) => {
        const list = this.idle.get(model) ?? [];
        list.push(v);
        this.idle.set(model, list);
      });
    if (!spare) this.onCaster?.(view.skin);
    view.place(position, scale, feet);
    return view;
  }
}

/** One prop's look: tint, outline and see-through state. */
export class EntityView implements BodyView {
  readonly mesh: InstancedMesh;
  private readonly base: Color3;
  private outline: OutlineState = 'none';
  private ghosted = false;
  private behind = false;

  constructor(
    factory: ViewFactory,
    private readonly archetype: Archetype,
    name: string,
    position: Vector3,
  ) {
    this.base = archetype.color.clone();
    this.mesh = archetype.createInstance(name);
    this.mesh.position.copyFrom(position);
    factory.onCaster?.(this.mesh);
  }

  private get colors(): Color4 {
    return this.mesh.instancedBuffers[this.archetype.kind] as Color4;
  }

  /** The colour it has when nothing is happening to it. */
  paint(color: Color3): void {
    this.base.copyFrom(color);
    this.setTint(color, 0);
  }

  /** How brightly its signal lamps shine; 1 is the usual. */
  set lamps(brightness: number) {
    this.colors.a = brightness;
  }

  setTint(tint: Color3, amount: number): void {
    const c = this.colors;
    // Above white, so a flash shows on bright bodies as well.
    c.r = this.base.r + (tint.r * 2 - this.base.r) * amount;
    c.g = this.base.g + (tint.g * 2 - this.base.g) * amount;
    c.b = this.base.b + (tint.b * 2 - this.base.b) * amount;
  }

  get covered(): boolean {
    return this.behind;
  }

  set covered(covered: boolean) {
    if (covered === this.behind) return;
    this.behind = covered;
    this.mesh.isVisible = !covered && !this.ghosted;
  }

  setOutline(state: OutlineState): void {
    if (state === 'none' && this.outline === 'none') return;
    this.outline = state;
    this.archetype.showHull(state === 'none' ? null : this.mesh, state);
  }

  setAlpha(alpha: number): void {
    const ghost = alpha < 0.995;
    if (!ghost && !this.ghosted) return;
    this.ghosted = ghost;
    this.mesh.isVisible = !ghost && !this.behind;
    this.archetype.showGhost(ghost ? this.mesh : null, alpha);
  }

  dispose(): void {
    // Detach shared meshes first; disposing the instance would take its children with it.
    this.setOutline('none');
    this.setAlpha(1);
    this.mesh.dispose();
  }
}

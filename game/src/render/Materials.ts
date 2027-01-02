import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { OutlineState } from '../entities/BodyView';
import { Painted } from '../city/Painted';
import { Occluded, type OcclusionMap } from './occluded';
import { atlasFinish, finishOf, finishTable, type Finish } from './finish';

const ATLAS = 'atlas';

const OUTLINE: Record<Exclude<OutlineState, 'none'>, [Color3, number]> = {
  ready: [new Color3(1, 0.85, 0.2), 1],
  heavy: [new Color3(0.6, 0.6, 0.66), 0.5],
  // Gravity's own colour.
  held: [new Color3(0.66, 0.42, 1), 0.9],
};

/** A texture's colours and, if it has one, the texture with its finish. */
interface Skin {
  color: BaseTexture;
  finish: BaseTexture | null;
}

/** Textures and the materials made from them. Most models share one texture, the atlas; people may have their own. */
export class Materials {
  /** Floors, walls and gates. Colour comes from the vertices, finish from a table they point into. */
  readonly surface: PBRMaterial;
  /** What keeps light from around out of corners. */
  readonly occlusion: OcclusionMap = { texture: null };
  private table: BaseTexture | null = null;
  private readonly built: PBRMaterial[] = [];
  private readonly outlines = new Map<string, StandardMaterial>();
  private readonly skins = new Map<string, Skin>();
  private readonly users = new Map<string, PBRMaterial[]>();

  constructor(readonly scene: Scene) {
    this.surface = this.lit('surface', [1, 1]);
  }

  /** Called by the page once there is a real GPU; tests run without. */
  setAtlas(url: string): void {
    // No mipmaps: they would bleed neighbouring palette cells into each other.
    const texture = new Texture(url, this.scene, { noMipmap: true, invertY: true });
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.setTexture(ATLAS, texture, this.finish(atlasFinish()));
    const table = this.finish(finishTable());
    table.coordinatesIndex = 1;
    this.surface.metallicTexture = table;
    this.table = table;
    for (const m of this.built) m.metallicTexture = table;
  }

  /** A texture of roughness and metal. Blended between pixels only when asked to. */
  finish({ data, width, height }: { data: Uint8Array; width: number; height: number }, smooth = false): RawTexture {
    const mode = smooth ? Texture.TRILINEAR_SAMPLINGMODE : Texture.NEAREST_SAMPLINGMODE;
    const texture = RawTexture.CreateRGBATexture(data as Uint8Array<ArrayBuffer>, width, height, this.scene, smooth, false, mode);
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    return texture;
  }

  setTexture(skin: string, color: BaseTexture, finish: BaseTexture | null = null): void {
    this.skins.set(skin, { color, finish });
    for (const m of this.users.get(skin) ?? []) this.dress(m, skin);
  }

  /** For one of the models in the pack. With `skin`, the name of a texture of its own, the texture says what it is made of. */
  palette(name: string, model: string, skin?: string): PBRMaterial {
    const m = this.lit(name, skin ? [1, 1] : finishOf(model));
    return this.use(m, skin ?? ATLAS);
  }

  /** Made of one thing unless a texture says otherwise. */
  lit(name: string, [roughness, metal]: Finish): PBRMaterial {
    const m = new PBRMaterial(name, this.scene);
    m.roughness = roughness;
    m.metallic = metal;
    m.useRoughnessFromMetallicTextureAlpha = false;
    m.useRoughnessFromMetallicTextureGreen = true;
    m.useMetallnessFromMetallicTextureBlue = true;
    // There is one sun.
    m.maxSimultaneousLights = 1;
    new Occluded(m, this.occlusion);
    return m;
  }

  private dress(m: PBRMaterial, skin: string): void {
    const { color = null, finish = null } = this.skins.get(skin) ?? {};
    m.albedoTexture = color;
    m.metallicTexture = finish;
  }

  /** The texture may arrive later. */
  private use(m: PBRMaterial, skin: string): PBRMaterial {
    this.dress(m, skin);
    const users = this.users.get(skin) ?? [];
    users.push(m);
    this.users.set(skin, users);
    return m;
  }

  /** For models made in code, which carry their colours and finishes themselves. */
  plain(name: string): PBRMaterial {
    const m = this.lit(name, [1, 1]);
    m.metallicTexture = this.table;
    new Painted(m);
    this.built.push(m);
    return m;
  }

  ghost(name: string, model: string, skin?: string): PBRMaterial {
    return this.seeThrough(this.palette(name, model, skin));
  }

  seeThrough(m: PBRMaterial): PBRMaterial {
    m.transparencyMode = Material.MATERIAL_ALPHABLEND;
    // Write depth so overlapping parts of one body do not show through each other.
    m.needDepthPrePass = true;
    return m;
  }

  outline(state: Exclude<OutlineState, 'none'>): StandardMaterial {
    let m = this.outlines.get(state);
    if (!m) {
      const [color, alpha] = OUTLINE[state];
      m = new StandardMaterial(`outline-${state}`, this.scene);
      m.disableLighting = true;
      m.emissiveColor = color;
      m.alpha = alpha;
      m.fogEnabled = false;
      // Inverted hull: draw only the far side of the enlarged shape, leaving a rim.
      m.sideOrientation = Material.ClockWiseSideOrientation;
      m.backFaceCulling = true;
      this.outlines.set(state, m);
    }
    return m;
  }
}

/** Light a body up in a colour. Half the amount should look like half, and light does not add up that way. */
export function shine(m: PBRMaterial, tint: Color3, amount: number): void {
  m.emissiveColor.set(tint.r * amount, tint.g * amount, tint.b * amount).toLinearSpaceToRef(m.emissiveColor);
}

/** Have the graphics card build a shader now rather than when the mesh first shows. */
export function prepare(mesh: Mesh): void {
  // If it fails now it will fail again when needed, and be reported then.
  mesh.material?.forceCompilationAsync(mesh).catch(() => undefined);
}

const OUTLINE_WIDTH = 0.045;

/** Push every vertex out along the average normal of all vertices in the same place. */
export function inflate(data: VertexData): Float32Array {
  const p = data.positions as Float32Array;
  const n = data.normals as Float32Array;
  const sums = new Map<string, [number, number, number]>();
  const key = (i: number) => `${Math.round(p[i] * 500)},${Math.round(p[i + 1] * 500)},${Math.round(p[i + 2] * 500)}`;
  for (let i = 0; i < p.length; i += 3) {
    const k = key(i);
    const s = sums.get(k) ?? [0, 0, 0];
    s[0] += n[i];
    s[1] += n[i + 1];
    s[2] += n[i + 2];
    sums.set(k, s);
  }
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const s = sums.get(key(i)) as [number, number, number];
    const length = Math.hypot(...s) || 1;
    for (let c = 0; c < 3; c++) out[i + c] = p[i + c] + (s[c] / length) * OUTLINE_WIDTH;
  }
  return out;
}


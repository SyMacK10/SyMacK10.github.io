import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { OutlineState } from '../entities/BodyView';

const ATLAS = 'atlas';

const OUTLINE: Record<Exclude<OutlineState, 'none'>, [Color3, number]> = {
  ready: [new Color3(1, 0.85, 0.2), 1],
  heavy: [new Color3(0.6, 0.6, 0.66), 0.5],
  // Gravity's own colour.
  held: [new Color3(0.66, 0.42, 1), 0.9],
};

/** Textures and the materials made from them. Most models share one texture, the atlas; people may have their own. */
export class Materials {
  private readonly outlines = new Map<string, StandardMaterial>();
  private readonly textures = new Map<string, BaseTexture>();
  private readonly users = new Map<string, StandardMaterial[]>();

  constructor(readonly scene: Scene) {}

  /** Called by the page once there is a real GPU; tests run without. */
  setAtlas(url: string): void {
    // No mipmaps: they would bleed neighbouring palette cells into each other.
    const texture = new Texture(url, this.scene, { noMipmap: true, invertY: true });
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.setTexture(ATLAS, texture);
  }

  setTexture(skin: string, texture: BaseTexture): void {
    this.textures.set(skin, texture);
    for (const m of this.users.get(skin) ?? []) m.diffuseTexture = texture;
  }

  /** `skin` names a texture; it may arrive later. */
  palette(name: string, skin = ATLAS): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.specularColor = Color3.Black();
    m.diffuseTexture = this.textures.get(skin) ?? null;
    const users = this.users.get(skin) ?? [];
    users.push(m);
    this.users.set(skin, users);
    return m;
  }

  ghost(name: string, skin = ATLAS): StandardMaterial {
    const m = this.palette(name, skin);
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


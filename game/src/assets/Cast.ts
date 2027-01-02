import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Rig } from '../anim/Rig';
import { clamp } from '../core/math';
import type { Pack } from './Pack';

/** How one character is dressed. Only for show: none of it changes a hitbox. */
export interface Look {
  /** Which body to wear, and whose texture it is painted with. */
  mesh?: string;
  skin?: string;
  /** Instead of those two: a body put together from a head and an outfit. */
  head?: string;
  outfit?: string;
  /** New colours by zone, as #rrggbb. Zones left out keep the original. */
  colors?: Record<string, string>;
  /** Thickness of the body and limbs. */
  build?: number;
  /** Drawn size against the usual. */
  height?: number;
  /** Other looks for the same kind of character, one of which is picked for each. */
  others?: string[];
}

/** What a player may change about the hero. */
export type LookChange = Pick<Look, 'colors' | 'build' | 'height' | 'head' | 'outfit'>;

export const BUILD_RANGE = [0.85, 1.25] as const;
export const HEIGHT_RANGE = [0.93, 1.07] as const;

/** Bones that do not take part in a change of build, or only partly. */
const STEADY: Record<string, number> = { head: 0, neck: 0.3, hand: 0.4, foot: 0.4, toes: 0.4 };

/** Without the downloaded people, these fill in with a body that is there. */
const STAND_INS: Record<string, string> = { marksman: 'agent', suppressor: 'riot', controller: 'agent', commander: 'captain' };

/** Where one part's picture sits in a texture shared by several, as shares of the whole. */
export interface Tile {
  skin: string;
  x: number;
  y: number;
  wide: number;
  tall: number;
}

/** Everyone in the game: bodies, animations and how each kind of character is dressed. */
export class Cast {
  readonly rig: Rig;
  onChange: ((model: string) => void) | undefined;
  private readonly looks = new Map<string, Look>();
  private readonly built = new Map<string, VertexData>();

  /** Without looks, every model wears the mesh of its own name, painted from the shared atlas. */
  constructor(
    readonly pack: Pack,
    looks: Record<string, Look> = {},
  ) {
    this.rig = new Rig(pack);
    for (const [model, look] of Object.entries(looks)) this.looks.set(model, look);
    // People in the street dress as they come.
    if (this.looks.size > 0) for (const skin of Object.keys(pack.zones)) if (/^(far-)?walker-/.test(skin)) this.looks.set(skin, { mesh: skin, skin });
  }

  get models(): string[] {
    return [...this.looks.keys()];
  }

  look(model: string): Look | undefined {
    return this.looks.get(model);
  }

  /** Which look the next one of a kind wears. */
  pick(model: string): string {
    const all = this.picks(model);
    return all[Math.floor(Math.random() * all.length)];
  }

  picks(model: string): string[] {
    return [model, ...(this.looks.get(model)?.others ?? [])];
  }

  /** The heads or outfits there are to choose from. */
  choices(part: 'head' | 'outfit'): string[] {
    return this.pack.named(`${part}-`);
  }

  /** The pictures a model is painted with, side by side, and the size they add up to. */
  sheet(model: string): { width: number; height: number; tiles: Tile[] } {
    return this.lay(this.looks.get(model));
  }

  /** The same for a look nobody wears yet. */
  lay(look: Look | undefined): { width: number; height: number; tiles: Tile[] } {
    const skins = look?.head && look.outfit ? [`outfit-${look.outfit}`, `head-${look.head}`] : [look?.skin ?? ''];
    const sizes = skins.map((s) => this.pack.pictures[s] ?? 1);
    const width = sizes.reduce((a, b) => a + b, 0);
    const height = Math.max(...sizes);
    let x = 0;
    const tiles = skins.map((skin, i) => {
      const tile = { skin, x: x / width, y: 0, wide: sizes[i] / width, tall: sizes[i] / height };
      x += sizes[i];
      return tile;
    });
    return { width, height, tiles };
  }

  height(model: string): number {
    return this.looks.get(model)?.height ?? 1;
  }

  change(model: string, change: LookChange): void {
    const look = this.looks.get(model);
    if (!look) return;
    const next = { ...look, ...change };
    next.build = clamp(next.build ?? 1, ...BUILD_RANGE);
    next.height = clamp(next.height ?? 1, ...HEIGHT_RANGE);
    for (const part of ['head', 'outfit'] as const) {
      if (next[part] !== look[part] && !this.pack.has(`${part}-${next[part]}`)) next[part] = look[part];
    }
    if (next.build !== (look.build ?? 1) || next.head !== look.head || next.outfit !== look.outfit) this.built.delete(model);
    this.looks.set(model, next);
    this.onChange?.(model);
  }

  /** Shared arrays: treat as read-only. */
  geometry(model: string): VertexData {
    let out = this.built.get(model);
    if (!out) {
      const look = this.looks.get(model);
      out = look?.head && look.outfit ? this.assemble(look) : this.pack.vertexData(look?.mesh ?? STAND_INS[model] ?? model);
      const build = look?.build ?? 1;
      if (build !== 1) {
        out = out.clone();
        out.positions = this.thicken(out, build - 1);
      }
      this.built.set(model, out);
    }
    return out;
  }

  /** One body out of a head and an outfit, with their texture coordinates moved to each one's tile. */
  private assemble(look: Look): VertexData {
    const parts = this.lay(look).tiles.map((tile) => ({ tile, data: this.pack.vertexData(tile.skin) }));
    const count = parts.reduce((n, { data }) => n + (data.positions as Float32Array).length / 3, 0);
    const join = (key: 'positions' | 'normals' | 'uvs' | 'matricesIndices' | 'matricesWeights', size: number) => {
      const all = new Float32Array(count * size);
      let at = 0;
      for (const { data } of parts) {
        all.set(data[key] as Float32Array, at);
        at += (data[key] as Float32Array).length;
      }
      return all;
    };
    const out = new VertexData();
    out.positions = join('positions', 3);
    out.normals = join('normals', 3);
    out.matricesIndices = join('matricesIndices', 4);
    out.matricesWeights = join('matricesWeights', 4);
    const uvs = (out.uvs = join('uvs', 2));
    const index: number[] = [];
    let start = 0;
    for (const { tile, data } of parts) {
      const n = (data.positions as Float32Array).length / 3;
      for (let i = start; i < start + n; i++) {
        uvs[i * 2] = tile.x + uvs[i * 2] * tile.wide;
        // Tiles hang from the top edge, and v counts from the bottom.
        uvs[i * 2 + 1] = 1 - (1 - uvs[i * 2 + 1]) * tile.tall;
      }
      for (const i of data.indices as Uint16Array) index.push(i + start);
      start += n;
    }
    out.indices = Uint32Array.from(index);
    return out;
  }

  /** Move every vertex away from the bones it follows, across them but not along them. */
  private thicken(data: VertexData, amount: number): Float32Array {
    const { rig } = this;
    const from = data.positions as Float32Array;
    const joints = data.matricesIndices as Float32Array;
    const weights = data.matricesWeights as Float32Array;
    const bones = rig.solve(rig.rest());
    const along = bones.map((b) => new Vector3(0, 1, 0).applyRotationQuaternion(b.rotation));
    const share = this.pack.skeleton.map((b) => STEADY[b.name.split('.')[0]] ?? 1);
    const out = from.slice();
    const v = new Vector3();
    for (let i = 0; i < from.length / 3; i++) {
      for (let k = 0; k < 4; k++) {
        const w = weights[i * 4 + k];
        const b = joints[i * 4 + k];
        if (w === 0 || share[b] === 0) continue;
        v.set(from[i * 3], from[i * 3 + 1], from[i * 3 + 2]).subtractInPlace(bones[b].position);
        const up = Vector3.Dot(v, along[b]);
        const by = w * share[b] * amount;
        out[i * 3] += (v.x - along[b].x * up) * by;
        out[i * 3 + 1] += (v.y - along[b].y * up) * by;
        out[i * 3 + 2] += (v.z - along[b].z * up) * by;
      }
    }
    return out;
  }
}

import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { seeded } from '../core/random';
import type { Materials } from '../render/Materials';
import { FacadeLook } from './FacadeLook';
import { drawFacade, FACADE_NAMES, FACADES, type FacadeName } from './facades';
import { grainTexture } from './ground';
import { paintSigns, SHEET } from './signs';
import type { Grid } from './streets';
import { WetGround, type Grain, type MirrorMap } from './WetGround';

/** How brightly rooms shine out into an overcast day. */
const GLOW = 0.62;
const SHOP_GLOW = 1.25;

/** Materials of the city. They have no textures until the page asks for them, which takes a real graphics card. */
export class CityLooks {
  readonly ground: PBRMaterial;
  readonly facades: Record<FacadeName, PBRMaterial>;
  /** Ledges, railway, posts: whatever was built from shapes. */
  readonly built: PBRMaterial;
  /** Lit signs and posters. */
  readonly boards: StandardMaterial;
  /** Lamps of the traffic lights. */
  readonly lenses: StandardMaterial;
  readonly mirror: MirrorMap = { texture: null };
  private readonly wet: WetGround;
  private readonly grain: Grain = { texture: null };
  private painted = false;

  constructor(
    private readonly scene: Scene,
    materials: Materials,
  ) {
    this.ground = materials.lit('city-ground', [1, 0]);
    this.wet = new WetGround(this.ground, this.grain, this.mirror);
    this.built = materials.plain('city-built');
    this.boards = new StandardMaterial('city-boards', scene);
    this.boards.disableLighting = true;
    this.boards.emissiveColor = new Color3(0.95, 0.95, 0.95);
    this.lenses = new StandardMaterial('city-lenses', scene);
    this.lenses.disableLighting = true;
    this.lenses.emissiveColor = Color3.White();
    this.lenses.backFaceCulling = false;
    this.facades = Object.fromEntries(
      FACADE_NAMES.map((name) => {
        const m = materials.lit(`facade-${name}`, [1, 1]);
        new FacadeLook(m, FACADES[name], name === 'shops' ? SHOP_GLOW : GLOW);
        return [name, m];
      }),
    ) as Record<FacadeName, PBRMaterial>;
  }

  /** Once; later calls do nothing. */
  paint(): void {
    if (this.painted) return;
    this.painted = true;
    const make = (data: Uint8Array, size: number, sharp = 8) => {
      const texture = RawTexture.CreateRGBATexture(data as Uint8Array<ArrayBuffer>, size, size, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
      texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = sharp;
      return texture;
    };
    FACADE_NAMES.forEach((name, i) => {
      const { color, relief, finish, size } = drawFacade(FACADES[name], i + 1);
      const m = this.facades[name];
      m.albedoTexture = make(color, size);
      m.bumpTexture = make(relief, size);
      m.metallicTexture = make(finish, size, 2);
    });
    const sheet = new DynamicTexture('signs', SHEET, this.scene, true);
    paintSigns(sheet.getContext() as CanvasRenderingContext2D, seeded(5));
    sheet.update();
    sheet.anisotropicFilteringLevel = 8;
    this.boards.emissiveTexture = sheet;
    this.boards.emissiveColor = Color3.Black();
    this.grain.texture = make(grainTexture(), 512, 4);
    this.wet.refresh();
  }

  /** Whether the ground's grain catches the light. */
  set rough(on: boolean) {
    this.wet.rough = on;
    this.wet.refresh();
  }

  /** Gutters and wheel tracks run along these streets. */
  follow(grid: Grid): void {
    this.wet.grid = [grid.avenues.length - 1, grid.streets.length - 1];
  }

  /** After the mirror came or went. */
  refresh(): void {
    this.wet.refresh();
  }
}

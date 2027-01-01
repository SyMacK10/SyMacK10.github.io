import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Cast, Look, Tile } from '../assets/Cast';
import type { Materials } from './Materials';
import { zoneFinish } from './finish';
import { repaint, type Picture } from './repaint';

export type PictureUrls = Record<string, { color: string; zones: string }>;

async function pixels(url: string): Promise<ImageData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`a character's texture did not load (${response.status})`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(image.width, image.height);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('this browser cannot read images');
  g.drawImage(image, 0, 0);
  return g.getImageData(0, 0, image.width, image.height);
}

/** A finish needs fewer pixels than colours do: one for a square this wide. */
const COARSE = 4;

/** Paints every character's texture in its own colours, and again when they change. */
export class Wardrobe {
  private readonly pictures = new Map<string, Promise<Picture>>();
  private readonly ready = new Map<string, Picture>();
  private readonly textures = new Map<string, RawTexture>();
  private readonly painted = new Map<string, string>();
  private readonly finishes = new Map<string, { skins: string; texture: RawTexture }>();

  constructor(
    private readonly cast: Cast,
    private readonly urls: PictureUrls,
  ) {}

  /** Fetch what a look needs. Do this before giving a character a new head or outfit. */
  async fetch(look: Look | undefined): Promise<void> {
    await Promise.all(this.cast.lay(look).tiles.map(({ skin }) => this.load(skin)));
  }

  async fetchAll(): Promise<void> {
    await Promise.all(this.cast.models.map((model) => this.fetch(this.cast.look(model))));
  }

  /** Paint everyone, and keep them painted from now on. */
  hang(materials: Materials): void {
    for (const model of this.cast.models) this.paint(model, materials);
    this.trim();
    const before = this.cast.onChange;
    this.cast.onChange = (model) => {
      before?.(model);
      this.paint(model, materials);
    };
  }

  /** Let go of pictures nobody needs to be repainted from. The hero's may be needed again. */
  trim(): void {
    const keep = new Set(this.cast.sheet('hero').tiles.map((t) => t.skin));
    for (const skin of [...this.pictures.keys()]) {
      if (keep.has(skin)) continue;
      this.pictures.delete(skin);
      this.ready.delete(skin);
    }
  }

  private load(skin: string): Promise<Picture> {
    let picture = this.pictures.get(skin);
    if (!picture) {
      const url = this.urls[skin];
      picture = Promise.all([pixels(url.color), pixels(url.zones)]).then(([color, zones]) => {
        const out = { width: color.width, height: color.height, color: color.data, zones: zones.data };
        this.ready.set(skin, out);
        return out;
      });
      // A failed download may be tried again.
      picture.catch(() => this.pictures.delete(skin));
      this.pictures.set(skin, picture);
    }
    return picture;
  }

  private paint(model: string, materials: Materials): void {
    const look = this.cast.look(model);
    if (!look) return;
    const { width, height, tiles } = this.cast.sheet(model);
    const key = JSON.stringify([tiles.map((t) => t.skin), look.colors ?? {}]);
    if (this.painted.get(model) === key || !tiles.every((t) => this.ready.has(t.skin))) return;
    this.painted.set(model, key);

    const sheet = tiles.length > 1 ? new Uint8Array(width * height * 4) : null;
    let data: Uint8Array | null = sheet;
    for (const { skin, x } of tiles) {
      const picture = this.ready.get(skin) as Picture;
      const colors = repaint(picture, this.cast.pack.zones[skin] ?? {}, look.colors ?? {});
      if (!sheet) data = colors;
      else {
        const row = picture.width * 4;
        for (let y = 0; y < picture.height; y++) sheet.set(colors.subarray(y * row, (y + 1) * row), (y * width + Math.round(x * width)) * 4);
      }
    }

    const finish = this.finish(model, width, height, tiles, materials);
    const old = this.textures.get(model);
    const size = old?.getSize();
    if (old && size?.width === width && size.height === height) {
      old.update(data as Uint8Array);
      materials.setTexture(model, old, finish);
      return;
    }
    const texture = RawTexture.CreateRGBATexture(data as Uint8Array<ArrayBuffer>, width, height, materials.scene, true, true, Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.anisotropicFilteringLevel = 4;
    this.textures.set(model, texture);
    materials.setTexture(model, texture, finish);
    old?.dispose();
  }

  /** What each part of a person is made of. Stays the same when only colours change. */
  private finish(model: string, width: number, height: number, tiles: Tile[], materials: Materials): RawTexture {
    const skins = tiles.map((t) => t.skin).join();
    const old = this.finishes.get(model);
    if (old?.skins === skins) return old.texture;
    const w = width / COARSE;
    const sheet = { data: new Uint8Array(w * (height / COARSE) * 4), width: w, height: height / COARSE };
    for (const { skin, x } of tiles) {
      const names = Object.keys(this.cast.pack.zones[skin] ?? {});
      const part = zoneFinish(this.ready.get(skin) as Picture, names, COARSE);
      const row = part.width * 4;
      for (let y = 0; y < part.height; y++) sheet.data.set(part.data.subarray(y * row, (y + 1) * row), (y * w + Math.round(x * w)) * 4);
    }
    const texture = materials.finish(sheet, true);
    this.finishes.set(model, { skins, texture });
    old?.texture.dispose();
    return texture;
  }
}

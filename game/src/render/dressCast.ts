import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Cast } from '../assets/Cast';
import type { Materials } from './Materials';
import { repaint, type Picture } from './repaint';

/** Load each skin's picture and its map of zones. */
export async function loadPictures(urls: Record<string, { color: string; zones: string }>): Promise<Record<string, Picture>> {
  const entries = Object.entries(urls).map(async ([skin, url]): Promise<[string, Picture]> => {
    const [color, zones] = await Promise.all([pixels(url.color), pixels(url.zones)]);
    return [skin, { width: color.width, height: color.height, color: color.data, zones: zones.data }];
  });
  return Object.fromEntries(await Promise.all(entries));
}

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

/** Give every character a texture in its own colours, and repaint it when they change. */
export function dressCast(cast: Cast, materials: Materials, pictures: Record<string, Picture>): void {
  const textures = new Map<string, RawTexture>();
  const painted = new Map<string, string>();
  const paint = (model: string) => {
    const look = cast.look(model);
    if (!look) return;
    const key = JSON.stringify(look.colors ?? {});
    if (painted.get(model) === key) return;
    painted.set(model, key);
    const picture = pictures[look.skin];
    const data = repaint(picture, cast.pack.zones[look.skin] ?? {}, look.colors ?? {});
    const old = textures.get(model);
    if (old) {
      old.update(data);
      return;
    }
    const { width, height } = picture;
    const texture = RawTexture.CreateRGBATexture(data, width, height, materials.scene, true, true, Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.anisotropicFilteringLevel = 4;
    textures.set(model, texture);
    materials.setTexture(model, texture);
  };
  for (const model of cast.models) paint(model);
  const before = cast.onChange;
  cast.onChange = (model) => {
    before?.(model);
    paint(model);
  };
}

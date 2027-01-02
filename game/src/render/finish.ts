import finishes from '../data/finishes.json';
import type { Picture } from './repaint';

/** How rough a surface is, from mirror to chalk, and how much of a bare metal. Both 0 to 1. */
export type Finish = readonly [roughness: number, metal: number];

const FINISHES = finishes.finishes as unknown as Record<string, Finish>;
const NAMES = Object.keys(FINISHES);

function named(kind: 'models' | 'surfaces' | 'zones', name: string): string {
  const finish = (finishes[kind] as Record<string, string>)[name];
  if (!finish || !(finish in FINISHES)) throw new Error(`No finish for "${name}" among the ${kind}`);
  return finish;
}

export const finishOf = (model: string): Finish => FINISHES[named('models', model)];

/** Textures of finishes are read the glTF way: roughness in green, metal in blue. */
function put(out: Uint8Array, at: number, [roughness, metal]: Finish): void {
  out[at] = 255;
  out[at + 1] = Math.round(roughness * 255);
  out[at + 2] = Math.round(metal * 255);
  out[at + 3] = 255;
}

/** One pixel for each finish, and where on it a level's surface finds its own. */
export function finishTable(): { data: Uint8Array; width: number; height: number } {
  const data = new Uint8Array(NAMES.length * 4);
  NAMES.forEach((name, i) => put(data, i * 4, FINISHES[name]));
  return { data, width: NAMES.length, height: 1 };
}
export const tableSpot = (surface: string): number => finishSpot(named('surfaces', surface));
export function finishSpot(finish: string): number {
  const i = NAMES.indexOf(finish);
  if (i < 0) throw new Error(`Unknown finish "${finish}"`);
  return (i + 0.5) / NAMES.length;
}

/** The atlas is a grid of colours this many across and down. */
const CELLS = { across: 32, down: 16 };
/** Cells of the atlas, as left, top, right and bottom, that are glass whatever the model around them is made of. */
const GLASS = [
  [0, 6, 1, 7],
  [23, 8, 23, 8],
];
const GLAZED: Finish = [0.25, 0];

/** What the atlas adds to a model's own finish: it is multiplied with this. Bottom row first. */
export function atlasFinish(): { data: Uint8Array; width: number; height: number } {
  const data = new Uint8Array(CELLS.across * CELLS.down * 4);
  for (let i = 0; i < data.length; i += 4) put(data, i, [1, 1]);
  for (const [left, top, right, bottom] of GLASS) {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) put(data, ((CELLS.down - 1 - y) * CELLS.across + x) * 4, GLAZED);
    }
  }
  return { data, width: CELLS.across, height: CELLS.down };
}

/** A person's finish from the zones of their picture, averaged over squares of `step` pixels. `zones` are named in order. */
export function zoneFinish({ width, height, zones }: Picture, names: readonly string[], step: number): { data: Uint8Array; width: number; height: number } {
  const kinds = names.map((name) => FINISHES[named('zones', name)]);
  const w = width / step;
  const h = height / step;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let roughness = 0;
      let metal = 0;
      for (let j = 0; j < step; j++) {
        for (let i = 0; i < step; i++) {
          const kind = kinds[zones[((y * step + j) * width + x * step + i) * 4]] ?? kinds[0];
          roughness += kind[0];
          metal += kind[1];
        }
      }
      put(data, (y * w + x) * 4, [roughness / step ** 2, metal / step ** 2]);
    }
  }
  return { data, width: w, height: h };
}

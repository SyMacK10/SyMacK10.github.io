/** A texture and, for each of its pixels, which zone of the character it belongs to. */
export interface Picture {
  width: number;
  height: number;
  /** RGBA */
  color: Uint8ClampedArray;
  /** RGBA, with the zone's number in red. */
  zones: Uint8ClampedArray;
}

/** How much of the original's own variation in hue survives a new colour. */
const KEEP = 0.25;
/** Highlights must not burn out when something dark is painted light. */
const SOFTEN = 0.45;
/** Skin is all one colour, and the eye is stricter with it. */
const SKIN = { keep: 0.1, soften: 0.75 };

const brightness = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

/**
 * Swap the colours of some zones, keeping the drawn lines and shading.
 * `averages` holds each zone's average colour, in the order the zones are numbered.
 */
export function repaint(
  { color, zones }: Picture,
  averages: Record<string, number[]>,
  colors: Record<string, string>,
): Uint8Array {
  const out = new Uint8Array(color);
  const swaps = Object.entries(averages).map(([zone, average]) => {
    const hex = colors[zone];
    if (!hex) return null;
    const to = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const light = Math.max(1, brightness(average[0], average[1], average[2]));
    const skin = zone === 'skin';
    const bend = Math.min(1, light / Math.max(1, brightness(to[0], to[1], to[2]))) ** (skin ? SKIN.soften : SOFTEN);
    return { to, average, light, bend, keep: skin ? SKIN.keep : KEEP };
  });
  for (let i = 0; i < out.length; i += 4) {
    const swap = swaps[zones[i]];
    if (!swap) continue;
    const { to, average, light, bend, keep } = swap;
    const k = brightness(color[i], color[i + 1], color[i + 2]) / light;
    const shade = bend === 1 ? k : k ** bend;
    for (let c = 0; c < 3; c++) {
      const v = to[c] * shade + (color[i + c] - average[c] * k) * keep;
      out[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return out;
}

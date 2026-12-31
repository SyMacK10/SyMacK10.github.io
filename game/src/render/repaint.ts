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
    return { to, average, light: Math.max(1, brightness(average[0], average[1], average[2])) };
  });
  for (let i = 0; i < out.length; i += 4) {
    const swap = swaps[zones[i]];
    if (!swap) continue;
    const { to, average, light } = swap;
    const k = brightness(color[i], color[i + 1], color[i + 2]) / light;
    for (let c = 0; c < 3; c++) {
      const v = to[c] * k + (color[i + c] - average[c] * k) * KEEP;
      out[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return out;
}

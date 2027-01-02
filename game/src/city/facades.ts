import { seeded } from '../core/random';

/** One kind of wall. A tile of its texture is two bays wide and two floors tall. */
export interface FacadeStyle {
  /** Metres between two columns of windows and between two floors. */
  bay: number;
  floor: number;
  /** Colours of wall, frame and spandrel. */
  wall: string;
  frame: string;
  panel: string;
  /** Colour of what the glass lets through and throws back. */
  glass: string;
  wallFinish: readonly [roughness: number, metal: number];
  /** Share of windows with a light on. */
  lit: number;
  /** Share of windows with a blind down. */
  blinds: number;
  /** Windows in a tile: left, bottom, width and height as shares of bay and floor. Panes are split by `mullions`. */
  window: readonly [number, number, number, number];
  mullions: number;
  /** A bar across the window at this share of its height; 0 for none. */
  transom: number;
  /** How far the glass lies back from the wall, in shares of a bay. */
  depth: number;
  /** Columns that stand out between the bays, as a share of a bay. */
  pier: number;
  /** Brick, stone courses or metal panels. */
  grain: 'brick' | 'stone' | 'panel' | 'ribs';
}

export const FACADES = {
  /** Cut limestone of the twenties. */
  limestone: {
    bay: 2.6, floor: 3.7, wall: '#9a9183', frame: '#3d3a35', panel: '#7e766a', glass: '#1a2022', wallFinish: [0.86, 0], lit: 0.2, blinds: 0.5,
    window: [0.24, 0.22, 0.52, 0.6], mullions: 1, transom: 0.5, depth: 0.1, pier: 0.16, grain: 'stone',
  },
  /** Black steel and bronze glass, all verticals. */
  bronze: {
    bay: 1.6, floor: 3.9, wall: '#1f1c1a', frame: '#151312', panel: '#28231f', glass: '#1c1712', wallFinish: [0.42, 0.5], lit: 0.26, blinds: 0.28,
    window: [0.07, 0.17, 0.86, 0.83], mullions: 0, transom: 0, depth: 0.08, pier: 0.07, grain: 'ribs',
  },
  /** A curtain of blue-green glass. */
  curtain: {
    bay: 1.55, floor: 3.9, wall: '#6d777d', frame: '#59646b', panel: '#34464c', glass: '#16282e', wallFinish: [0.3, 0.6], lit: 0.16, blinds: 0.14,
    window: [0.03, 0.2, 0.94, 0.78], mullions: 0, transom: 0, depth: 0.03, pier: 0, grain: 'panel',
  },
  /** Red-brown brick with wide three-part windows. */
  chicago: {
    bay: 4.8, floor: 3.9, wall: '#6b4436', frame: '#d0c6b2', panel: '#8a7f70', glass: '#1a1f21', wallFinish: [0.9, 0], lit: 0.24, blinds: 0.42,
    window: [0.13, 0.2, 0.74, 0.62], mullions: 2, transom: 0.72, depth: 0.05, pier: 0.1, grain: 'brick',
  },
  /** Pale concrete bands from the seventies. */
  ribbon: {
    bay: 3, floor: 3.7, wall: '#8d8b86', frame: '#35373a', panel: '#7d7b77', glass: '#15191c', wallFinish: [0.82, 0], lit: 0.24, blinds: 0.4,
    window: [0, 0.36, 1, 0.52], mullions: 1, transom: 0, depth: 0.05, pier: 0, grain: 'panel',
  },
  /** Cream terracotta, tall and narrow. */
  gothic: {
    bay: 2.2, floor: 3.8, wall: '#b3a993', frame: '#4a4438', panel: '#8f8571', glass: '#171b1d', wallFinish: [0.6, 0], lit: 0.2, blinds: 0.4,
    window: [0.24, 0.24, 0.52, 0.62], mullions: 1, transom: 0.66, depth: 0.14, pier: 0.24, grain: 'stone',
  },
  /** The ground floor: shop windows between dark piers. */
  shops: {
    bay: 4.6, floor: 4.8, wall: '#3a3734', frame: '#191a1c', panel: '#26272a', glass: '#101416', wallFinish: [0.5, 0], lit: 0.86, blinds: 0,
    window: [0.07, 0.09, 0.86, 0.68], mullions: 2, transom: 0.8, depth: 0.05, pier: 0.07, grain: 'stone',
  },
} satisfies Record<string, FacadeStyle>;
export type FacadeName = keyof typeof FACADES;
export const FACADE_NAMES = Object.keys(FACADES) as FacadeName[];

export interface Picture {
  size: number;
  /** Colour, with the share of glass where transparency would be. */
  color: Uint8Array;
  relief: Uint8Array;
  /** Roughness in green, metal in blue. */
  finish: Uint8Array;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const SIZE = 512;
/** How much steeper edges look than they are. */
const STEEP = 26;

/** Draws one tile of a wall, pixel by pixel: what it is made of, how high each point stands, and from that how it catches the light. */
export function drawFacade(style: FacadeStyle, seed: number, size = SIZE): Picture {
  const random = seeded(seed);
  const half = size / 2;
  const noise = Float32Array.from({ length: size * size }, () => random());
  const color = new Uint8Array(size * size * 4);
  const finish = new Uint8Array(size * size * 4).fill(255);
  const height = new Float32Array(size * size);
  const [wall, frame, panel, glass] = [style.wall, style.frame, style.panel, style.glass].map(rgb);
  const [left, low, wide, tall] = style.window;
  const perMetre = { x: half / style.bay, y: half / style.floor };
  const line = (metres: number, axis: 'x' | 'y') => Math.max(metres, 1.2 / perMetre[axis]);
  const stones = new Map<number, number>();
  const stone = (i: number, j: number) => {
    const k = i * 977 + j;
    let v = stones.get(k);
    if (v === undefined) stones.set(k, (v = random()));
    return v;
  };

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const at = py * size + px;
      const bay = px < half ? 0 : 1;
      const u = (px % half) / half;
      const v = (py % half) / half;
      // Metres from the lower left corner of the tile.
      const x = px / perMetre.x;
      const y = py / perMetre.y;
      let c = wall;
      let h = 0;
      let shade = 1;
      let [rough, metal] = style.wallFinish as readonly [number, number];
      let clear = 0;
      const inX = Math.min(u - left, left + wide - u) * style.bay;
      const inY = Math.min(v - low, low + tall - v) * style.floor;
      const inside = Math.min(inX, inY);
      const edge = Math.min(u, 1 - u);
      const grain = noise[at];

      if (edge < style.pier / 2) {
        h = 0.06;
        shade = 1.04;
      } else if (u > left && u < left + wide && v < low && style.grain !== 'brick') {
        // The panel below a window.
        c = panel;
        h = -0.02;
      }
      if (inside >= 0) {
        const rim = line(0.05, 'x');
        let bar = inside < rim;
        for (let i = 1; i <= style.mullions; i++) {
          // Of three panes the middle one is the widest.
          const split = style.mullions === 2 ? [0.24, 0.76][i - 1] : i / (style.mullions + 1);
          if (Math.abs(u - left - wide * split) * style.bay < rim * 0.6) bar = true;
        }
        if (style.transom && Math.abs((v - low) / tall - style.transom) * tall * style.floor < line(0.03, 'y')) bar = true;
        h = -style.depth * style.bay;
        if (bar) {
          c = frame;
          h += 0.03;
          rough = 0.45;
          metal = 0.2;
        } else {
          c = glass;
          rough = 0.05;
          metal = 0;
          clear = 1;
        }
        // The lintel throws a shadow, and so does the side.
        const shadow = (low + tall - v) * style.floor;
        shade = 1 - 0.55 * Math.max(0, 1 - shadow / (style.depth * style.bay * 2.4 + 0.05)) - 0.25 * Math.max(0, 1 - inX / (style.depth * style.bay + 0.03));
      } else {
        // Dirt runs down from the sills.
        const below = v < low ? (low - v) * style.floor : 9;
        if (u > left && u < left + wide && below < 0.9) shade *= 1 - 0.16 * (1 - below / 0.9) * (0.4 + 0.6 * stone(Math.floor(x * 9), 7));
        if (v < low && low - v < 0.03 && u > left - 0.02 && u < left + wide + 0.02) h = Math.max(h, 0.05);
        if (style.grain === 'brick') {
          const row = Math.floor(y / 0.15);
          const across = x / 0.44 + (row % 2) * 0.5;
          const mortar = (y / 0.15) % 1 < 0.16 || across % 1 < 0.06;
          shade *= mortar ? 0.72 : 0.84 + 0.3 * stone(Math.floor(across), row + 20);
          h += mortar ? -0.012 : 0;
        } else if (style.grain === 'stone') {
          const row = Math.floor(y / 0.62);
          const across = x / 1.24 + (row % 2) * 0.5;
          const joint = (y / 0.62) % 1 < 0.035 || across % 1 < 0.018;
          shade *= joint ? 0.66 : 0.92 + 0.15 * stone(Math.floor(across), row + 50);
          h += joint ? -0.015 : 0;
        } else if (style.grain === 'panel') {
          const joint = Math.min(u, 1 - u) * style.bay < 0.02 || v * style.floor < 0.03;
          shade *= joint ? 0.6 : 0.96 + 0.07 * stone(bay, py < half ? 1 : 2);
          h += joint ? -0.015 : 0;
        }
      }
      height[at] = h;
      const k = shade * (0.965 + 0.07 * grain);
      for (let i = 0; i < 3; i++) color[at * 4 + i] = Math.min(255, c[i] * k);
      color[at * 4 + 3] = clear * 255;
      finish[at * 4 + 1] = Math.min(1, rough * (clear ? 1 : 0.94 + 0.12 * grain)) * 255;
      finish[at * 4 + 2] = metal * 255;
    }
  }

  const relief = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = (i: number, j: number) => height[((y + j + size) % size) * size + ((x + i + size) % size)];
      const dx = (h(-1, 0) - h(1, 0)) * STEEP;
      const dy = (h(0, -1) - h(0, 1)) * STEEP;
      const length = Math.hypot(dx, dy, 1);
      relief.set([127.5 + (dx / length) * 127.5, 127.5 + (dy / length) * 127.5, 127.5 + 127.5 / length], (y * size + x) * 4);
    }
  }
  return { size, color, relief, finish };
}

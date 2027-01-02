import type { Random } from '../core/random';

/** All lettering sits on one sheet: shop fronts on the left, upright signs and posters on the right. */
export const SHEET = { width: 2048, height: 1024 };

/** A place on the sheet as left, bottom, right and top, in shares of it, and how it lights up. */
export interface Cut {
  uv: [number, number, number, number];
  /** Colour of the light around it, or null if it has none. */
  glow: string | null;
}

interface Front {
  text: string;
  ink: string;
  ground: string;
  font: string;
  glow?: string;
}

/** Nobody trades under these names here. */
const FRONTS: Front[] = [
  { text: 'LANTERN COFFEE', ink: '#ffe3b0', ground: '#1f2b26', font: '700 38px Georgia, serif', glow: '#ffcf8a' },
  { text: 'Marlowe & Finch', ink: '#f4ecd8', ground: '#2a1d1a', font: 'italic 700 42px Georgia, serif' },
  { text: 'WINDROW BANK', ink: '#ffffff', ground: '#14325c', font: '800 38px Arial, sans-serif', glow: '#9cc4ff' },
  { text: 'DEEP DISH HOUSE', ink: '#ffd04a', ground: '#7c1712', font: '900 38px Arial Black, Arial, sans-serif', glow: '#ff9a5c' },
  { text: 'nineteen records', ink: '#ff6fb0', ground: '#16141c', font: '700 40px Trebuchet MS, sans-serif', glow: '#ff6fb0' },
  { text: 'ALDERMAN HATS', ink: '#e8d9b4', ground: '#241f18', font: '700 38px Georgia, serif' },
  { text: 'QUICKLUNCH', ink: '#ffffff', ground: '#b3241c', font: 'italic 900 42px Arial, sans-serif', glow: '#ff7a66' },
  { text: 'Parcel & Post', ink: '#1d2c44', ground: '#d8d2c2', font: '700 40px Georgia, serif' },
  { text: 'NORTH PIER OPTICAL', ink: '#dff6ff', ground: '#0d3b46', font: '700 34px Arial, sans-serif', glow: '#8fe6ff' },
  { text: 'HALSEY SHOES', ink: '#f7f2e6', ground: '#3b3a38', font: '800 38px Arial, sans-serif' },
  { text: 'The Corner Tap', ink: '#8dffb0', ground: '#111a14', font: 'italic 700 42px Georgia, serif', glow: '#7dffa4' },
  { text: 'LOOP LOCKSMITH', ink: '#1a1a1a', ground: '#d9a526', font: '900 36px Arial, sans-serif' },
  { text: 'CAMERA EXCHANGE', ink: '#ffffff', ground: '#1b1b1f', font: '700 36px Arial, sans-serif', glow: '#cfd8ff' },
  { text: 'Petal Street Flowers', ink: '#ffe6ef', ground: '#4a2338', font: 'italic 700 36px Georgia, serif' },
  { text: 'FIVE-MINUTE TAILOR', ink: '#f1e8d2', ground: '#20323f', font: '700 34px Georgia, serif' },
  { text: 'PHARMACY', ink: '#ffffff', ground: '#0f6b45', font: '900 42px Arial, sans-serif', glow: '#7affc0' },
  { text: 'LAKEFRONT TRAVEL', ink: '#ffffff', ground: '#1a6a9a', font: '800 36px Arial, sans-serif', glow: '#9adcff' },
  { text: 'Books Below Ground', ink: '#f6e7c1', ground: '#2b2019', font: '700 36px Georgia, serif' },
  { text: 'PARKING', ink: '#ffffff', ground: '#1c3fa8', font: '900 44px Arial, sans-serif', glow: '#8fa8ff' },
  { text: 'STOCKYARD GRILL', ink: '#ffb347', ground: '#1c120d', font: '900 38px Georgia, serif', glow: '#ffa64d' },
  { text: 'eleventh hour watches', ink: '#e7e3da', ground: '#171a20', font: '400 34px Georgia, serif' },
  { text: 'DONUTS · DONUTS', ink: '#ff5f8f', ground: '#fff3e2', font: '900 38px Arial Black, Arial, sans-serif', glow: '#ffb0c8' },
  { text: 'UNION TRUST', ink: '#efe6cf', ground: '#33302b', font: '700 42px Georgia, serif' },
  { text: 'WIRELESS & REPAIR', ink: '#10151c', ground: '#7bd1ff', font: '900 34px Arial, sans-serif', glow: '#7bd1ff' },
];

interface Blade {
  text: string;
  ink: string;
  ground: string;
  glow: string;
}

const BLADES: Blade[] = [
  { text: 'PALMETTO', ink: '#ffe2a8', ground: '#7a1410', glow: '#ffb45c' },
  { text: 'HOTEL', ink: '#ff5a4a', ground: '#15110f', glow: '#ff5a4a' },
  { text: 'PARK', ink: '#ffffff', ground: '#1c3fa8', glow: '#8fa8ff' },
  { text: 'ORPHIC', ink: '#fff0c4', ground: '#0e3b36', glow: '#ffd98a' },
  { text: 'JAZZ', ink: '#6fd6ff', ground: '#12131c', glow: '#6fd6ff' },
  { text: 'STEAKS', ink: '#ffcf5a', ground: '#3a0d0b', glow: '#ff9f4a' },
  { text: 'LOANS', ink: '#7dffa4', ground: '#101812', glow: '#7dffa4' },
  { text: 'DINER', ink: '#ff7ab8', ground: '#171019', glow: '#ff7ab8' },
];

const POSTERS: [string, string, string, string][] = [
  ['THE LONG DAY', 'IN CINEMAS NOW', '#141a26', '#ff8a3c'],
  ['STAY', 'WHERE THE LAKE IS', '#0f4a5a', '#e8f4f0'],
  ['BLUE LINE', 'GET THERE BEFORE YOU LEFT', '#123a86', '#ffffff'],
  ['WE SEE YOU', 'AGENCY FOR PUBLIC CALM', '#dfe3e6', '#b3201a'],
];

const FRONT = { across: 512, tall: 42.66 };
const ROWS = FRONTS.length / 2;

export function frontCut(i: number): Cut {
  const k = i % FRONTS.length;
  const [column, row] = [Math.floor(k / ROWS), k % ROWS];
  const h = 1 / ROWS;
  return { uv: [column / 4 + 0.002, 1 - (row + 1) * h + 0.004, (column + 1) / 4 - 0.002, 1 - row * h - 0.004], glow: FRONTS[k].glow ?? null };
}

export function bladeCut(i: number): Cut {
  const k = i % BLADES.length;
  return { uv: [0.5 + k / 16 + 0.002, 0.504, 0.5 + (k + 1) / 16 - 0.002, 0.996], glow: BLADES[k].glow };
}

export function posterCut(i: number): Cut {
  const k = i % POSTERS.length;
  return { uv: [0.5 + k / 8 + 0.002, 0.004, 0.5 + (k + 1) / 8 - 0.002, 0.496], glow: '#dfe8ff' };
}

export const FRONT_COUNT = FRONTS.length;
export const BLADE_COUNT = BLADES.length;

/** Paints the sheet. Needs a browser. */
export function paintSigns(g: CanvasRenderingContext2D, random: Random): void {
  const { width, height } = SHEET;
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const wear = (x: number, y: number, w: number, h: number) => {
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgb(0 0 0 / ${0.05 + random() * 0.1})`;
      g.fillRect(x + random() * w, y, 1 + random() * 2, h * (0.3 + random() * 0.7));
    }
  };
  const tall = height / ROWS;
  FRONTS.forEach(({ text, ink, ground, font, glow }, i) => {
    const [x, y] = [Math.floor(i / ROWS) * FRONT.across, (i % ROWS) * tall];
    g.fillStyle = ground;
    g.fillRect(x, y, FRONT.across, tall);
    g.save();
    g.beginPath();
    g.rect(x, y, FRONT.across, tall);
    g.clip();
    g.font = font.replace(/(\d+)px/, (_, px) => `${Math.round(px * 1.45)}px`);
    const scale = Math.min(1, (FRONT.across - 36) / g.measureText(text).width);
    g.translate(x + FRONT.across / 2, y + tall / 2 + 2);
    g.scale(scale, 1);
    if (glow) {
      g.shadowColor = glow;
      g.shadowBlur = 14;
    }
    g.fillStyle = ink;
    g.fillText(text, 0, 0);
    g.restore();
    wear(x, y, FRONT.across, tall);
  });
  BLADES.forEach(({ text, ink, ground, glow }, i) => {
    const [x, w, h] = [width / 2 + i * 128, 128, 512];
    g.fillStyle = ground;
    g.fillRect(x, 0, w, h);
    g.strokeStyle = ink;
    g.lineWidth = 5;
    g.strokeRect(x + 9, 9, w - 18, h - 18);
    // Bulbs around the edge.
    g.fillStyle = '#fff3cf';
    for (let t = 0; t < 26; t++) for (const sx of [18, w - 18]) g.fillRect(x + sx - 2, 18 + t * 19, 4, 4);
    g.save();
    g.shadowColor = glow;
    g.shadowBlur = 18;
    g.fillStyle = ink;
    const step = (h - 64) / text.length;
    g.font = `900 ${Math.min(74, step * 1.02)}px Arial Black, Arial, sans-serif`;
    [...text].forEach((letter, k) => g.fillText(letter, x + w / 2, 32 + step * (k + 0.5) + 4));
    g.restore();
  });
  POSTERS.forEach(([head, foot, ground, ink], i) => {
    const [x, y, w, h] = [width / 2 + i * 256, 512, 256, 512];
    const fade = g.createLinearGradient(x, y, x, y + h);
    fade.addColorStop(0, ground);
    fade.addColorStop(1, '#0a0c10');
    g.fillStyle = fade;
    g.fillRect(x, y, w, h);
    g.fillStyle = ink;
    g.globalAlpha = 0.9;
    g.beginPath();
    g.arc(x + w / 2, y + h * 0.56, 74, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = ground;
    g.fillRect(x, y + h * 0.56 + 8, w, 12);
    g.fillRect(x, y + h * 0.56 + 34, w, 7);
    g.fillStyle = ink;
    g.font = '900 60px Arial, sans-serif';
    g.save();
    g.translate(x + w / 2, y + 72);
    g.scale(Math.min(1, (w - 28) / g.measureText(head).width), 1);
    g.fillText(head, 0, 0);
    g.restore();
    g.font = '700 17px Arial, sans-serif';
    g.save();
    g.translate(x + w / 2, y + h - 40);
    g.scale(Math.min(1, (w - 24) / g.measureText(foot).width), 1);
    g.fillText(foot, 0, 0);
    g.restore();
  });
}

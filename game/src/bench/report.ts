import { EFFECTS, LEVELS, type Effect, type Level } from '../render/quality';
import { BUSIEST, HEAVIEST, VIEWS } from './views';

/** One view at one level, drawn for a while. Times in ms. */
export interface Sample {
  /** Each frame, from the start of the game's work until the graphics card was done. */
  frames: number[];
  /** Averages: playing the game, telling the card what to draw, and the card's own work, if it tells. */
  world: number;
  draw: number;
  gpu: number | null;
  /** Per frame, over all passes. */
  draws: number;
  triangles: number;
  shadowTriangles: number;
}

export interface Reading {
  view: string;
  level: Level;
  /** Switched off for this one. */
  off: Effect | null;
  samples: Sample[];
}

export interface Machine {
  card: string;
  browser: string;
  width: number;
  height: number;
}

export interface Summary {
  average: number;
  /** Average of the slowest hundredth of all frames. */
  slowest: number;
  world: number;
  draw: number;
  gpu: number | null;
  draws: number;
  triangles: number;
  shadowTriangles: number;
  /** How far apart the usual frames of the rounds were: as a share, and in ms. */
  apart: number;
  gap: number;
}

export const BUDGET = 1000 / 60;
/** Rounds further apart than this, as a share and in ms, say more about the computer than about the game. */
export const AGREE = 0.05;
export const AGREE_MS = 0.4;

/** A few stalls shift an average, but not this. */
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

export function summarise({ samples }: Reading): Summary {
  const all = samples.flatMap((s) => s.frames).sort((a, b) => b - a);
  const rounds = samples.map((s) => median(s.frames));
  const gap = Math.max(...rounds) - Math.min(...rounds);
  const average = mean(all);
  const gpu = samples.map((s) => s.gpu).filter((v) => v !== null);
  const of = (pick: (s: Sample) => number) => mean(samples.map(pick));
  return {
    average,
    slowest: mean(all.slice(0, Math.max(1, Math.round(all.length / 100)))),
    world: of((s) => s.world),
    draw: of((s) => s.draw),
    gpu: gpu.length === samples.length ? mean(gpu) : null,
    draws: of((s) => s.draws),
    triangles: of((s) => s.triangles),
    shadowTriangles: of((s) => s.shadowTriangles),
    apart: gap / mean(rounds),
    gap,
  };
}

export type Verdict = 'holds' | 'dips' | 'misses';

/** Whether a level keeps up with a 60 Hz screen in one view, usually the heaviest. */
export function verdict(readings: readonly Reading[], level: Level, view = HEAVIEST): Verdict | null {
  const reading = readings.find((r) => r.view === view && r.level === level && !r.off);
  if (!reading) return null;
  const { average, slowest } = summarise(reading);
  return slowest <= BUDGET ? 'holds' : average <= BUDGET ? 'dips' : 'misses';
}

/** What each effect adds to a frame in the view it is tried in, in ms, dearest first. */
export function prices(readings: readonly Reading[]): { effect: Effect; frame: number; gpu: number | null }[] {
  const fullOf = (r: Reading) => readings.find((other) => other.view === r.view && other.level === 'high' && !other.off);
  return readings
    .filter((r) => r.off && fullOf(r))
    .map((r) => {
      const all = summarise(fullOf(r) as Reading);
      const less = summarise(r);
      return {
        effect: r.off as Effect,
        frame: all.average - less.average,
        gpu: all.gpu !== null && less.gpu !== null ? all.gpu - less.gpu : null,
      };
    })
    .sort((a, b) => b.frame - a.frame);
}

/** Drawn by the processor: fine to compare with itself, but it says nothing about a real card. */
export const isSoftware = (card: string): boolean => /swiftshader|llvmpipe|softpipe|basic render/i.test(card);

const VERDICTS: Record<Verdict, string> = {
  holds: 'holds 60 fps',
  dips: 'averages 60 fps, but dips below,',
  misses: 'does not reach 60 fps',
};
export const LEVEL_NAMES: Record<Level, string> = { high: 'High', medium: 'Medium', low: 'Low' };

/** The outcome in plain words. */
export function findings(readings: readonly Reading[], machine: Machine): string[] {
  const out: string[] = [];
  const software = isSoftware(machine.card);
  if (software) out.push('The browser drew without the graphics card, so these times say nothing about 60 fps. Draw calls and triangles are right.');
  for (const level of software ? [] : LEVELS) {
    for (const [view, where] of [[HEAVIEST, 'in the load test'], [BUSIEST, 'downtown']]) {
      const v = verdict(readings, level, view);
      if (v) out.push(`${LEVEL_NAMES[level]} ${VERDICTS[v]} ${where}.`);
    }
  }
  const apart = Math.max(0, ...readings.map(summarise).filter((s) => s.gap > AGREE_MS).map((s) => s.apart));
  if (apart > AGREE) out.push(`The two rounds differ by up to ${Math.round(apart * 100)}%. Plug in the charger, close other programs and measure again.`);
  return out;
}

const ms = (v: number | null) => (v === null ? '–' : v.toFixed(1));
const thousands = (v: number) => `${Math.round(v / 1000)}k`;

export interface Table {
  head: string[];
  rows: string[][];
}

export function speedTable(readings: readonly Reading[]): Table {
  return {
    head: ['View', 'Quality', 'Frame', 'Slowest 1%', 'Game', 'Drawing', 'Card', 'Draw calls', 'Triangles', 'In shadows', 'Rounds apart'],
    rows: readings
      .filter((r) => !r.off)
      .map((r) => {
        const s = summarise(r);
        return [
          VIEWS.find((v) => v.id === r.view)?.name ?? r.view,
          LEVEL_NAMES[r.level],
          ...[s.average, s.slowest, s.world, s.draw, s.gpu].map(ms),
          String(Math.round(s.draws)),
          thousands(s.triangles),
          thousands(s.shadowTriangles),
          `${(s.apart * 100).toFixed(1)}%`,
        ];
      }),
  };
}

export function priceTable(readings: readonly Reading[]): Table {
  return {
    head: ['Effect', 'Frame', 'Card'],
    rows: prices(readings).map((p) => [EFFECTS[p.effect].name, ms(p.frame), ms(p.gpu)]),
  };
}

const markdown = ({ head, rows }: Table) =>
  [head, head.map((_, i) => (i === 0 ? '---' : '---:')), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

/** An entry for RENDER_LEDGER.md. */
export function ledgerEntry(readings: readonly Reading[], machine: Machine, date: string): string {
  return [
    `### ${date} · (what changed)`,
    `${machine.card}, ${machine.browser}, ${machine.width} × ${machine.height}. Times in ms.`,
    findings(readings, machine)
      .map((line) => `- ${line}`)
      .join('\n'),
    markdown(speedTable(readings)),
    'What each effect adds on high, in the load test, or downtown if it is only to be seen there:',
    markdown(priceTable(readings)),
    '',
  ].join('\n\n');
}

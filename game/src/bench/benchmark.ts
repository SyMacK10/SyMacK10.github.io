import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Game } from '../Game';
import { DETAIL, EFFECTS, EFFECT_IDS, LEVELS, without, type Effect, type Level } from '../render/quality';
import type { Rendering } from '../render/setupRendering';
import { GpuClock } from './GpuClock';
import type { Machine, Reading, Sample } from './report';
import { BUSIEST, HEAVIEST, repeatably, Take, VIEWS, type View } from './views';

export const WIDTH = 1920;
export const HEIGHT = 1080;
/** Frames per view, level and round. Fewer on a slow computer, which would take forever. */
const FRAMES = [30, 150];
/** What one round of one view may take, in ms, before it gets fewer. */
const PATIENCE = 4000;
/** Pictures drawn before the clock starts, so that the card is awake. */
const WARM = 25;
const WARM_TIME = 1500;
const READY_TIME = 10000;

export interface Options {
  width?: number;
  height?: number;
  views?: readonly View[];
  levels?: readonly Level[];
  effects?: readonly Effect[];
  rounds?: number;
  frames?: number;
  /** Called before each part. Throw here to stop. */
  onPart?: (done: number, total: number, view: View, level: Level) => void;
  /** Called after each frame. Throw here to stop. */
  onFrame?: () => void;
}

/** A moment for the browser to do its own work. Unlike timers, not slowed down when used often. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/**
 * Draws the same scenes at every level, as fast as it can, and times each frame until the graphics card is done with it.
 * So it is not held back to the screen's own rate, and a frame takes a little longer here than in play, where the
 * processor can go on with the next one.
 */
export async function benchmark(game: Game, rendering: Rendering, options: Options = {}): Promise<{ readings: Reading[]; machine: Machine }> {
  const { width = WIDTH, height = HEIGHT, views = VIEWS, levels = LEVELS, effects = EFFECT_IDS, rounds = 2 } = options;
  const { scene } = game;
  const engine = scene.getEngine() as Engine;
  const gl = engine.getRenderingCanvas()?.getContext('webgl2');
  if (!gl) throw new Error('There is nothing to draw on');
  const clock = GpuClock.create(gl);
  const pixel = new Uint8Array(4);

  const count = { draws: 0, triangles: 0, shadow: 0 };
  let inShadow = false;
  const tally = (fill: number, vertices: number, instances = 0) => {
    const triangles = fill === 0 ? (vertices / 3) * Math.max(1, instances) : 0;
    count.draws++;
    count.triangles += triangles;
    if (inShadow) count.shadow += triangles;
  };
  const { drawElementsType, drawArraysType, getDeltaTime } = engine;
  // Effects move by the time between two pictures, which here has to be the same each time.
  let moving = false;
  engine.getDeltaTime = () => (moving ? 1000 / 60 : 0);
  engine.drawElementsType = (fill, start, vertices, instances) => {
    tally(fill, vertices, instances);
    drawElementsType.call(engine, fill, start, vertices, instances);
  };
  engine.drawArraysType = (fill, start, vertices, instances) => {
    tally(fill, vertices, instances);
    drawArraysType.call(engine, fill, start, vertices, instances);
  };

  const render = () => {
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  };
  /** Reading a pixel back is the one sure way to wait for the card. */
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

  const readings: Reading[] = [
    ...views.flatMap((view) => levels.map((level) => ({ view: view.id, level, off: null, samples: [] }))),
    ...effects.map((off) => ({ view: 'downtown' in EFFECTS[off] ? BUSIEST : HEAVIEST, level: 'high' as const, off, samples: [] })),
  ];
  const lengths = new Map<Reading, number>();

  const measure = async (reading: Reading, view: View): Promise<Sample> => {
    const detail = without(DETAIL[reading.level], reading.off ? [reading.off] : []);
    // As on a screen with one pixel per point.
    const share = Math.min(1, detail.sharpness);
    engine.setSize(Math.round(width * share), Math.round(height * share));
    rendering.setDetail(detail);
    const take = new Take(game, view);
    const draw = () => repeatably(take.random, render);

    moving = false;
    draw();
    await Promise.race([scene.whenReadyAsync(true), new Promise((resolve) => setTimeout(resolve, READY_TIME))]);
    for (const from = performance.now(); !repeatably(take.random, () => rendering.rehearse()) && performance.now() - from < READY_TIME; ) await breathe();
    const warm: number[] = [];
    for (let i = 0, from = performance.now(); i < WARM && (i < 3 || performance.now() - from < WARM_TIME); i++) {
      const before = performance.now();
      draw();
      finish();
      warm.push(performance.now() - before);
      options.onFrame?.();
      await breathe();
    }
    const usual = warm.sort((a, b) => a - b)[warm.length >> 1];
    const frames = options.frames ?? lengths.get(reading) ?? Math.round(Math.min(FRAMES[1], Math.max(FRAMES[0], PATIENCE / usual)));
    lengths.set(reading, frames);

    moving = true;
    const map = scene.lights[0]?.getShadowGenerator()?.getShadowMap();
    const before = map?.onBeforeRenderObservable.add(() => void (inShadow = true));
    const after = map?.onAfterRenderObservable.add(() => void (inShadow = false));
    count.draws = count.triangles = count.shadow = 0;
    const times: number[] = [];
    let world = 0;
    let drawing = 0;
    try {
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        take.step();
        const t1 = performance.now();
        if (clock) clock.time(draw);
        else draw();
        const t2 = performance.now();
        finish();
        times.push(performance.now() - t0);
        world += t1 - t0;
        drawing += t2 - t1;
        options.onFrame?.();
        await breathe();
      }
    } finally {
      if (before) map?.onBeforeRenderObservable.remove(before);
      if (after) map?.onAfterRenderObservable.remove(after);
      inShadow = false;
    }
    return {
      frames: times,
      world: world / frames,
      draw: drawing / frames,
      gpu: clock && (await clock.average(breathe)),
      draws: count.draws / frames,
      triangles: count.triangles / frames,
      shadowTriangles: count.shadow / frames,
    };
  };

  try {
    let done = 0;
    for (let round = 0; round < rounds; round++) {
      // There and back again: a computer that slows down as it warms up then does so for everything alike.
      const order = round % 2 === 0 ? readings : [...readings].reverse();
      for (const reading of order) {
        const view = VIEWS.find((v) => v.id === reading.view) as View;
        options.onPart?.(done++, readings.length * rounds, view, reading.level);
        reading.samples.push(await measure(reading, view));
      }
    }
  } finally {
    Object.assign(engine, { drawElementsType, drawArraysType, getDeltaTime });
  }
  const { renderer } = engine.getGlInfo();
  return { readings, machine: { card: renderer, browser: browserName(navigator.userAgent), width, height } };
}

export function browserName(agent: string): string {
  const [, name, version] = /(Edg|Firefox|Chrome|Version)\/(\d+)/.exec(agent.replace(/Chrome(.*Edg\/)/, '$1')) ?? [];
  return name ? `${{ Edg: 'Edge', Version: 'Safari' }[name] ?? name} ${version}` : 'unknown browser';
}

import type { Block } from './loop';

/** Corners are cut this much, so that nothing goes missing before it is fully behind them. */
const SPARE = 3.5;

/** Tells what stands behind buildings. They are higher than anyone can fly, so seen from above is enough. */
export class Sight {
  private readonly blocks: Block[];

  constructor(blocks: readonly Block[]) {
    this.blocks = blocks.map(([a, b, c, d]): Block => [a + SPARE, b + SPARE, c - SPARE, d - SPARE]).filter(([a, b, c, d]) => a < c && b < d);
  }

  /** Whether a building stands between two places. */
  blocked(x0: number, z0: number, x1: number, z1: number): boolean {
    const [dx, dz] = [x1 - x0, z1 - z0];
    for (const [a, b, c, d] of this.blocks) {
      let from = 0;
      let to = 1;
      if (Math.abs(dx) < 1e-6) {
        if (x0 < a || x0 > c) continue;
      } else {
        const [p, q] = [(a - x0) / dx, (c - x0) / dx];
        from = Math.max(from, Math.min(p, q));
        to = Math.min(to, Math.max(p, q));
      }
      if (Math.abs(dz) < 1e-6) {
        if (z0 < b || z0 > d) continue;
      } else {
        const [p, q] = [(b - z0) / dz, (d - z0) / dz];
        from = Math.max(from, Math.min(p, q));
        to = Math.min(to, Math.max(p, q));
      }
      if (from < to) return true;
    }
    return false;
  }
}

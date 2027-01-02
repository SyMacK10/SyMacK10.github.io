import type { Streets } from './skyline';

/** Measures of the crossing, in metres from its middle. The avenue runs along z, the side street along x and under the elevated railway. */
export const STREETS = {
  avenue: 14,
  street: 10.5,
  reach: 185,
  /** Where the pavement begins. */
  curbX: 9,
  curbZ: 6,
  /** Height of the pavement. */
  curb: 0.12,
} as const satisfies Streets & Record<string, number>;

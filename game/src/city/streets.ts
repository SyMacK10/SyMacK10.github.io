/** Measures of every street downtown, in metres from its middle. Avenues run along z, side streets along x. */
export const STREETS = {
  avenue: 14,
  street: 10.5,
  /** How far the streets are drawn beyond the last crossing. */
  reach: 185,
  /** Where the pavement begins. */
  curbX: 9,
  curbZ: 6,
  /** Height of the pavement. */
  curb: 0.12,
} as const;

/** From one avenue to the next, and from one side street to the next. */
export const APART = { x: 96, z: 92 } as const;

/** Which streets there are. The first of each runs through the origin, and the others follow at equal distances. */
export interface Grid {
  avenues: readonly number[];
  streets: readonly number[];
  /** Side streets that are closed to traffic. */
  closed: readonly number[];
  /** How far anyone can walk. */
  play: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** How far beyond that anything drives. */
  traffic: number;
  /** Stretches of pavement, along one side of a street, that something is built on. */
  barred?: readonly { axis: 'x' | 'z'; street: number; side: 1 | -1; from: number; to: number }[];
  /** More than 1 where there are fewer cars. */
  sparse: number;
  /** The railway runs over the first side street, and people wait for the bus beside it. */
  elevated?: boolean;
  /** A river between the first and the second side street, from one quay to the other. The avenues cross it. */
  river?: readonly [south: number, north: number];
}

/** Nothing of a town: somewhere with no streets at all. */
export const nowhere = (play: Grid['play']): Grid => ({ avenues: [], streets: [], closed: [], play, traffic: 0, sparse: 1 });

const HALF = 46;
/** Where the elevated railway runs: over the first side street. */
export const RAIL_STREET = 0;

/** One crossing. The benchmark films it, so it stays as it is. */
export const CROSSING: Grid = {
  avenues: [0],
  streets: [0],
  closed: [],
  play: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
  traffic: STREETS.reach - 4 - HALF,
  sparse: 1,
  elevated: true,
};

/** Two avenues and two side streets, with room for a station in the east. */
export const LOOP: Grid = {
  avenues: [0, APART.x],
  streets: [0, APART.z],
  closed: [APART.z],
  play: { minX: -HALF, maxX: APART.x + 56, minZ: -HALF, maxZ: APART.z + HALF },
  traffic: 110,
  sparse: 1.35,
  elevated: true,
  barred: [
    // The bridge, the checkpoint, and the stairs up to the station.
    { axis: 'x', street: APART.z, side: -1, from: -110, to: -34 },
    { axis: 'x', street: APART.z, side: 1, from: -110, to: -34 },
    { axis: 'x', street: APART.z, side: -1, from: 138, to: 166 },
    { axis: 'x', street: APART.z, side: 1, from: 138, to: 166 },
    { axis: 'x', street: 0, side: -1, from: 128, to: 156 },
  ],
};

/** Whether something is built on this stretch of pavement; `side` is where it lies, seen from the middle of the street. */
export const isBarred = (grid: Grid, axis: 'x' | 'z', street: number, side: number, s: number): boolean =>
  (grid.barred ?? []).some((b) => b.axis === axis && b.street === street && b.side * side > 0 && s > b.from && s < b.to);

/** Every crossing, as x and z. */
export const crossings = ({ avenues, streets }: Grid): [number, number][] => avenues.flatMap((x) => streets.map((z): [number, number] => [x, z]));

/** Distance to the closest of these lines. */
export const offLine = (lines: readonly number[], v: number): number => lines.reduce((least, at) => Math.min(least, Math.abs(v - at)), Infinity);

/** Where the streets end for whoever looks along them. */
export function ends({ avenues, streets, play }: Grid): { west: number; east: number; south: number; north: number } {
  const { reach } = STREETS;
  if (avenues.length === 0) return { west: play.minX, east: play.maxX, south: play.minZ, north: play.maxZ };
  return { west: avenues[0] - reach, east: avenues[avenues.length - 1] + reach, south: streets[0] - reach, north: streets[streets.length - 1] + reach };
}

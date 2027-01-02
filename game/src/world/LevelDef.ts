import type { CityPlan } from '../city/plan';
import type { Theme } from '../data';

export interface BoxDef {
  pos: number[];
  size: number[];
  /** Surface name. An empty one means the box only collides: a model supplies its looks. */
  color?: string;
  yaw?: number;
  /** Tilt about its own x axis. */
  pitch?: number;
}

/** Rises from `fromZ` to `toZ`, in either direction. */
export interface RampDef {
  x: number;
  width: number;
  fromZ: number;
  toZ: number;
  height: number;
  /** Where it starts from, if not from the ground. */
  base?: number;
  color?: string;
}

export interface PlacedProp {
  type: string;
  pos: number[];
  yaw: number;
}

export interface PlacedModel {
  model: string;
  pos: number[];
  yaw: number;
  /** Tilt about the model's own x axis. */
  pitch?: number;
  scale?: number[];
}

/** Something a lifted agent can hold on to. */
export interface PostDef {
  x: number;
  z: number;
  bottom: number;
  top: number;
}

/** Everything a room or street is made of, in world coordinates. */
export interface LevelDef {
  /** Light and weather, where no district decides them. */
  theme?: Theme;
  /** How far up the power tree the player starts here. */
  tier?: number;
  /** Buildings and streets drawn by the city itself. Then nothing else is drawn of ground and walls. */
  city?: CityPlan;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  wallHeight: number;
  /** Whether the outer walls are drawn. In the street, buildings stand there instead. */
  showWalls: boolean;
  /** Surfaces of floor and walls, if not the usual ones. */
  floor?: string;
  walls?: string;
  /** No floor but what the boxes make. */
  bare?: boolean;
  /** The floor ends this far from the middle, and beyond it there is nothing. */
  deck?: number;
  /** The ceiling is drawn. */
  roof?: boolean;
  ceiling: number;
  playerStart: number[];
  boxes: BoxDef[];
  ramps: RampDef[];
  props: PlacedProp[];
  decor: PlacedModel[];
  posts: PostDef[];
  /** Cargo hanging from a crane: x, z, yaw. */
  hoists?: number[][];
  /** Flat painted areas: x, z, width, depth, colour. */
  paint: { pos: number[]; size: number[]; color: string }[];
}

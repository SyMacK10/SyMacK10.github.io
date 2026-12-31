export interface BoxDef {
  pos: number[];
  size: number[];
  /** Surface name. An empty one means the box only collides: a model supplies its looks. */
  color?: string;
  yaw?: number;
}

/** Rises from `fromZ` to `toZ`, in either direction. */
export interface RampDef {
  x: number;
  width: number;
  fromZ: number;
  toZ: number;
  height: number;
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
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  wallHeight: number;
  /** Whether the outer walls are drawn. In the street, buildings stand there instead. */
  showWalls: boolean;
  ceiling: number;
  playerStart: number[];
  boxes: BoxDef[];
  ramps: RampDef[];
  props: PlacedProp[];
  decor: PlacedModel[];
  posts: PostDef[];
  /** Flat painted areas: x, z, width, depth, colour. */
  paint: { pos: number[]; size: number[]; color: string }[];
}

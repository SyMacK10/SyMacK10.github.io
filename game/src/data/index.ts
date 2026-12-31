import type { Look } from '../assets/Cast';
import type { RampDef } from '../world/LevelDef';
import district1 from './district1.json';
import enemies from './enemies.json';
import heat from './heat.json';
import looks from './looks.json';
import modifiers from './modifiers.json';
import player from './player.json';
import props from './props.json';
import scenery from './scenery.json';

export interface PartDef {
  size: number[];
  offset: number[];
  /** A cylinder standing in the box, instead of the box. */
  round?: boolean;
}

export interface BlastDef {
  radius: number;
  damage: number;
}

export interface PropDef {
  model: string;
  scale?: number;
  tint?: number[];
  /** Anything with a weight is a dynamic, grabbable body. Without one the prop is fixed. */
  weight?: number;
  health: number;
  friction: number;
  restitution: number;
  /** Goes off when destroyed. */
  blast?: BlastDef;
  parts: PartDef[];
}

export interface EnemyDef {
  brain: string;
  model: string;
  scale: number;
  weight: number;
  health: number;
  radius: number;
  height: number;
  friction: number;
  restitution: number;
  moveSpeed: number;
  acceleration: number;
  /** Radians per second. Slow turners can be flanked. */
  turnSpeed: number;
  preferredRange: number;
  shootRange?: number;
  shotCooldown?: number;
  shotWindup?: number;
  shotSpeed?: number;
  shotDamage?: number;
  shotSpread?: number;
  /** Knocked off its feet by a hit that would change its speed by this much. */
  knockdownSpeed: number;
  recoverDelay: number;
  corpseTime: number;
  /** Added to the heat meter when it dies. */
  heat: number;
  /** Grabs hold of posts and colleagues when lifted. */
  clings?: boolean;
  /** Prop type carried in front. */
  shield?: string;
  hover?: number;
  bashRange?: number;
  bashWindup?: number;
  bashDamage?: number;
  bashKnock?: number;
  bashCooldown?: number;
  blast?: BlastDef;
  boss?: typeof enemies.captain.boss;
}

export type WardenDef = typeof enemies.warden;
export type PlayerDef = typeof player;
export type HeatDef = typeof heat;

type Placed = (string | number)[];

export interface BlockDef {
  id: string;
  name: string;
  /** Position, size, surface. Block coordinates: x across the street, z along it from 0. */
  boxes: (number[] | string)[][];
  ramps: RampDef[];
  /** Model, x, z, yaw, and the height it stands at if not the ground. */
  scenery: Placed[];
  /** Type, x, z, yaw, and the height it stands at if not the ground. */
  props: Placed[];
  /** Type, x, z, and floor height if not the ground. */
  enemies: Placed[];
  /** Where reinforcements drop in: x, z. */
  spawns: number[][];
  /** Where the two locks sit on the gate at the far end: x, y. */
  locks: number[][];
  /** Relative odds of each reinforcement type. */
  mix: Record<string, number>;
}

export interface DistrictDef {
  name: string;
  halfWidth: number;
  startLength: number;
  blockLength: number;
  blocksPerRun: number;
  /** How many of a block's listed enemies are waiting, by how far into the run it comes. */
  waiting: number[];
  blocks: BlockDef[];
  boss: BlockDef;
}

export interface SceneryDef {
  solid?: number[];
  /** Four thin legs at this spacing instead of one solid. */
  legs?: number[];
  post?: boolean;
  /** Offset of the pole from the middle of the model. */
  poleX?: number;
}

export interface ModifierDef {
  id: string;
  name: string;
  tree: 'gravity' | 'shared';
  text: string;
}

export const PROPS: Record<string, PropDef> = props;
export const ENEMIES: Record<string, EnemyDef> = enemies;
export const WARDEN: WardenDef = enemies.warden;
export const PLAYER: PlayerDef = player;
export const HEAT: HeatDef = heat;
export const SCENERY: Record<string, SceneryDef> = scenery;
export const DISTRICT_1: DistrictDef = district1 as unknown as DistrictDef;
export const MODIFIERS: ModifierDef[] = modifiers as ModifierDef[];

export function lookup<T>(table: Record<string, T>, type: string, what: string): T {
  const def = table[type];
  if (!def) throw new Error(`Unknown ${what} "${type}"`);
  return def;
}

export const LOOKS: Record<string, Look> = looks;

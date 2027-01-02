import type { Look } from '../assets/Cast';
import type { SoundDef } from '../audio/Mixer';
import type { Score } from '../audio/Music';
import type { RampDef } from '../world/LevelDef';
import district1 from './district1.json';
import district2 from './district2.json';
import district3 from './district3.json';
import district4 from './district4.json';
import enemies from './enemies.json';
import heat from './heat.json';
import lab from './lab.json';
import creator from './creator.json';
import hints from './hints.json';
import looks from './looks.json';
import music from './music.json';
import sounds from './sounds.json';
import modifiers from './modifiers.json';
import player from './player.json';
import powers from './powers.json';
import props from './props.json';
import scenery from './scenery.json';
import story from './story.json';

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
  /** What it sounds like when it hits something; metal plate if left out. */
  sound?: string;
  /** Anything with a weight is a dynamic, grabbable body. Without one the prop is fixed. */
  weight?: number;
  health: number;
  friction: number;
  restitution: number;
  /** Goes off when destroyed. */
  blast?: BlastDef;
  /** Only a thrown body or an explosion can break it. */
  armoured?: boolean;
  /** Made for the city, and left out of the mix of props for the stress test, which has to stay as it was. */
  city?: boolean;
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
  /** Powers do not work within this distance of it. */
  field?: number;
  boss?: BossDef;
}

/** What every boss has. The rest of its numbers are up to its own class. */
export interface BossDef {
  name: string;
  hint: string;
  /** Most that one hit can take, so that no lucky throw ends a fight. */
  maxHit: number;
}
export type CaptainStats = typeof enemies.captain.boss;
export type ControllerStats = typeof enemies.controller.boss;
export type CommanderStats = typeof enemies.commander.boss;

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
  /** Cargo hanging from a crane: x, z, yaw. */
  hoists?: number[][];
  /** Things that happen at the same second every day. */
  strikes?: StrikeDef[];
  /** Where reinforcements drop in: x, z. */
  spawns: number[][];
  /** Where the two locks sit on the gate at the far end: x, y. */
  locks: number[][];
  /** Relative odds of each reinforcement type. */
  mix: Record<string, number>;
}

/** An accident waiting to happen, `at` seconds after the player enters the block. */
export interface StrikeDef {
  at: number;
  x: number;
  z: number;
  radius: number;
  damage: number;
}

/** A track along the whole district, and when its trains come, in seconds from arriving there. */
export interface TrainDef {
  x: number;
  way: number;
  first: number;
  every: number;
}

export type DistrictTheme = 'street' | 'subway' | 'yard' | 'bridge';
export type Theme = DistrictTheme | 'downtown' | 'underground' | 'railyard' | 'river';

export interface DistrictDef {
  name: string;
  theme: DistrictTheme;
  arrival: string;
  halfWidth: number;
  /** Enemies kept on the player at no heat and at full heat. */
  active: number[];
  /** How much of the usual heat a takedown adds: later districts have more people in them. */
  heatRate?: number;
  trains?: TrainDef[];
  /** Half the width of the floor, where it ends before the walls do. */
  deck?: number;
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
  /** Thickness and height of those legs. */
  legSize?: number[];
  post?: boolean;
  /** Offset of the pole from the middle of the model. */
  poleX?: number;
}

export interface ModifierDef {
  id: string;
  name: string;
  tree: TreeId | 'shared';
  text: string;
  /** Has to be bought in the lab first. */
  volume?: number;
  /** Useless before this tier. */
  tier?: number;
}

/** One tier of a power tree. Not tied to a district. */
export interface PowerDef {
  name: string;
  text: string;
  /** Gravity only: the heaviest that can be lifted, and how many at once. */
  maxLift?: number;
  hands?: number;
}

export const TREE_IDS = ['gravity', 'time', 'elements'] as const;
export type TreeId = (typeof TREE_IDS)[number];

/** Each tree owns one verb, and fills the same four controls, one with every tier. */
export interface TreeDef {
  name: string;
  verb: string;
  text: string;
  tiers: PowerDef[];
}

export interface LabDef {
  id: string;
  group: string;
  name: string;
  text: string;
  /** Price of each level. */
  costs: number[];
}

export const PROPS: Record<string, PropDef> = props;
export const ENEMIES: Record<string, EnemyDef> = enemies;
export const WARDEN: WardenDef = enemies.warden;
export const PLAYER: PlayerDef = player;
export const HEAT: HeatDef = heat;
export const SCENERY: Record<string, SceneryDef> = scenery;
export const DISTRICTS = [district1, district2, district3, district4] as unknown as DistrictDef[];
export const TREES: Record<TreeId, TreeDef> = powers;
export const TOP_TIER = 4;
export const LAB: LabDef[] = lab;
export const STORY = story;
export const MODIFIERS: ModifierDef[] = modifiers as ModifierDef[];

export function lookup<T>(table: Record<string, T>, type: string, what: string): T {
  const def = table[type];
  if (!def) throw new Error(`Unknown ${what} "${type}"`);
  return def;
}

export const SOUNDS: Record<string, SoundDef> = sounds;
export const SCORES: Record<Theme, Score> = music;
export const CREATOR = creator;
export const HINTS = hints;
export type HintId = keyof typeof hints;
export const LOOKS: Record<string, Look> = looks;

import enemies from './enemies.json';
import plaza from './plaza.json';
import player from './player.json';
import props from './props.json';

export interface PartDef {
  size: number[];
  offset: number[];
}

export interface PropDef {
  /** Anything with a weight is a dynamic, grabbable body. Without one the prop is fixed. */
  weight?: number;
  health: number;
  friction: number;
  restitution: number;
  color: number[];
  parts: PartDef[];
}

export type EnemyDef = (typeof enemies)['grunt'];
export type PlayerDef = typeof player;
export type PlazaDef = typeof plaza;

export const PROPS: Record<string, PropDef> = props;
export const ENEMIES: Record<string, EnemyDef> = enemies;
export const PLAYER: PlayerDef = player;
export const PLAZA: PlazaDef = plaza;

export function lookup<T>(table: Record<string, T>, type: string, what: string): T {
  const def = table[type];
  if (!def) throw new Error(`Unknown ${what} "${type}"`);
  return def;
}

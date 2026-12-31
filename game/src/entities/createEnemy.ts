import { ENEMIES, lookup } from '../data';
import { Agent } from './Agent';
import { Captain } from './Captain';
import { Drone } from './Drone';
import type { Enemy, EnemyParts } from './Enemy';
import { Riot } from './Riot';

/** Which class runs each `brain` named in `enemies.json`. */
const BRAINS: Record<string, new (parts: EnemyParts) => Enemy> = {
  agent: Agent,
  riot: Riot,
  drone: Drone,
  captain: Captain,
};

export function createEnemy(parts: Omit<EnemyParts, 'def'>): Enemy {
  const def = lookup(ENEMIES, parts.type, 'enemy');
  return new (lookup(BRAINS, def.brain, 'brain'))({ ...parts, def });
}

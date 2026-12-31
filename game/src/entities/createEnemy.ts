import { ENEMIES, lookup } from '../data';
import { Agent } from './Agent';
import { Captain } from './Captain';
import { Commander } from './Commander';
import { Controller } from './Controller';
import { Drone } from './Drone';
import type { Enemy, EnemyParts } from './Enemy';
import { Marksman } from './Marksman';
import { Riot } from './Riot';
import { Suppressor } from './Suppressor';

/** Which class runs each `brain` named in `enemies.json`. */
const BRAINS: Record<string, new (parts: EnemyParts) => Enemy> = {
  agent: Agent,
  riot: Riot,
  drone: Drone,
  marksman: Marksman,
  suppressor: Suppressor,
  captain: Captain,
  controller: Controller,
  commander: Commander,
};

export function createEnemy(parts: Omit<EnemyParts, 'def'>): Enemy {
  const def = lookup(ENEMIES, parts.type, 'enemy');
  return new (lookup(BRAINS, def.brain, 'brain'))({ ...parts, def });
}

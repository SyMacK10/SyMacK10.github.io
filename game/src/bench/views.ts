import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { seeded } from '../core/random';
import { layOutLoop } from '../city/loop';
import { layOutCrossing } from '../city/plan';
import type { Game } from '../Game';

export interface View {
  id: string;
  name: string;
  district: number;
  /** Downtown instead: one crossing of it, or all there is. */
  downtown?: 'crossing' | 'loop';
  /** Where the lens is and what it looks at, in metres from where the player starts. */
  from: [number, number, number];
  at: [number, number, number];
  /** Enemies and loose props added to those already there. */
  crowd?: [number, number];
}

/** The same pictures every time. New ones go at the end, and old ones stay as they are, or old readings mean nothing. */
export const VIEWS: readonly View[] = [
  { id: 'street', name: 'Street, wide', district: 0, from: [5, 5, -3], at: [-2, 0, 22] },
  { id: 'hero', name: 'Hero, close', district: 0, from: [-0.7, 0.75, 2.1], at: [0, 0.1, 0] },
  { id: 'yard', name: 'Rail yard, wide', district: 2, from: [5, 5, -3], at: [-2, 0, 22] },
  { id: 'load', name: 'Load test', district: 0, from: [0.6, 1.1, -3.4], at: [0.4, 0.2, 12], crowd: [20, 150] },
  { id: 'crossing', name: 'Downtown crossing', district: 0, downtown: 'crossing', from: [-2.4, 1.3, -5], at: [-1.2, 4.2, 30], crowd: [20, 150] },
  { id: 'loop', name: 'Downtown, all of it', district: 0, downtown: 'loop', from: [-2.4, 1.3, -5], at: [-1.2, 4.2, 30], crowd: [20, 150] },
];
/** What the game has to cope with at 60 frames a second. */
export const HEAVIEST = 'load';
/** The same number of enemies and props, in the city as it is meant to be. */
export const BUSIEST = 'loop';

const SEED = 5;
const STEP = 1 / 60;
/** Time for props to come to rest and for enemies to arrive. */
const SETTLE = 90;

/** The game throws dice all over the place. Loads them, but only while it runs, as music and the like do so too. */
export function repeatably<T>(random: () => number, act: () => T): T {
  const before = Math.random;
  Math.random = random;
  try {
    return act();
  } finally {
    Math.random = before;
  }
}

/**
 * Plays a scene without a player. Two fresh worlds that are given the same scenes in the same order show exactly the same.
 * Played again in the same world, a scene differs by a hair: the physics engine goes through its bodies in another order.
 */
export class Take {
  readonly random = seeded(SEED);
  private readonly from: Vector3;
  private readonly at: Vector3;

  constructor(
    private readonly game: Game,
    view: View,
  ) {
    repeatably(this.random, () => {
      if (view.downtown) game.visit(view.downtown === 'loop' ? layOutLoop() : layOutCrossing());
      else {
        game.visit(null);
        game.reset(SEED);
      }
      if (view.district > 0) game.travel(view.district);
      game.camera.shake = 0;
      if (view.crowd) game.spawnStress(...view.crowd);
    });
    const start = Vector3.FromArray(game.level.def.playerStart);
    this.from = start.add(Vector3.FromArray(view.from));
    this.at = start.add(Vector3.FromArray(view.at));
    for (let i = 0; i < SETTLE; i++) this.step();
  }

  /** One frame of play, always equally long. */
  step(): void {
    const { game } = this;
    repeatably(this.random, () => game.frame(STEP));
    game.player.heal(Infinity);
    game.camera.film(this.from, this.at);
    game.player.setAlpha(1);
  }
}

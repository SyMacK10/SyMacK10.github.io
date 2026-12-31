import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { StrikeDef } from '../data';
import type { Game } from '../Game';
import { Layer } from '../physics/PhysicsWorld';

/** All the warning there is the first time: too little to get clear from the middle. */
const FIRST_WARNING = 0.55;
/** How far ahead a danger is remembered once it has happened. */
export const MEMORY = 4;
const TO_ENEMIES = 160;

interface Pending extends StrikeDef {
  key: string;
  known: boolean;
  shown: boolean;
}

/** Accidents that happen at the same second in the same place every day. Nobody can know, except from last time. */
export class Strikes {
  time = 0;
  private readonly pending: Pending[];

  constructor(
    private readonly game: Game,
    block: string,
    defs: readonly StrikeDef[],
    private readonly startZ: number,
    /** Seconds of foresight for those that are remembered. */
    private readonly foresight: number,
    private readonly onRemember: () => void,
  ) {
    this.pending = defs.map((d, i) => {
      const key = `${block}:${i}`;
      return { ...d, key, known: game.profile.knows(key), shown: false };
    });
  }

  update(dt: number): void {
    this.time += dt;
    for (const s of this.pending) {
      const lead = s.known ? this.foresight : FIRST_WARNING;
      if (s.shown || this.time < s.at - lead) continue;
      s.shown = true;
      this.begin(s, Math.max(0.1, s.at - this.time));
      if (s.known) this.onRemember();
    }
  }

  private begin(s: Pending, seconds: number): void {
    const { game } = this;
    const top = new Vector3(s.x, 9, this.startZ + s.z);
    const ground = game.physics.raycast(top, top.add(new Vector3(0, -12, 0)), Layer.World)?.point ?? new Vector3(s.x, 0, top.z);
    ground.y = Math.min(ground.y, 0.7);
    game.telegraphs.add(
      ground,
      s.radius,
      seconds,
      () => {
        game.profile.learn(s.key);
        game.events.emit('thud', { point: ground, strength: 1 });
        game.blasts.add({ point: ground, radius: s.radius, damage: TO_ENEMIES, color: 'fire', hurtsPlayer: s.damage });
      },
      s.known ? 'memory' : 'warning',
    );
  }
}

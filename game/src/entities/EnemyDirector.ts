import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Beams } from '../combat/Beams';
import type { Blasts } from '../combat/Blasts';
import type { Fields } from '../combat/Fields';
import type { Telegraphs } from '../combat/Telegraphs';
import type { EventBus, GameEvents } from '../core/events';
import { PROPS } from '../data';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { FlowField } from '../world/FlowField';
import type { OrientedBox } from '../core/math';
import { createEnemy } from './createEnemy';
import type { Enemy, EnemyContext } from './Enemy';
import type { Entity } from './Entity';
import type { EntityWorld } from './EntityWorld';
import type { ViewFactory } from './EntityView';
import type { Player } from './Player';
import type { Projectiles } from './Projectiles';
import { Shield } from './Shield';

const PATH_INTERVAL = 0.25;
/** Minimum time between any two enemies opening fire. */
const SHOT_SPACING = 0.45;
/** Props heavier than this are walked around rather than pushed. */
const OBSTACLE_WEIGHT = 150;
const AGENT_RADIUS = 0.45;

/** Runs all enemies: shared pathing and turn-taking on shots. Who arrives when is up to the run. */
export class EnemyDirector implements EnemyContext {
  /** Set by whoever is in charge of reinforcements. */
  onCall: ((count: number, below: number) => boolean) | undefined;
  /** Closed doors and the like. */
  barriers: () => readonly OrientedBox[] = () => [];
  hides: (p: Vector3) => boolean = () => false;
  /** Reinforcements appear this far up: at the roofs, or just under the ceiling. */
  dropHeight = 15;
  /** In a large place, only what is this near the player matters for finding the way. */
  reach = Infinity;
  private readonly enemies = new Set<Enemy>();
  private pathTimer = 0;
  private shotTimer = 0;

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly views: ViewFactory,
    private readonly entities: EntityWorld,
    /** Replaced when a new level is loaded. */
    public flow: FlowField,
    readonly player: Player,
    readonly projectiles: Projectiles,
    readonly blasts: Blasts,
    readonly telegraphs: Telegraphs,
    readonly beams: Beams,
    readonly fields: Fields,
    readonly hit: (entity: Entity, damage: number) => void,
    private readonly events: EventBus<GameEvents>,
  ) {}

  get list(): ReadonlySet<Enemy> {
    return this.enemies;
  }

  get aliveCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  spawn(type: string, floor: Vector3): Enemy {
    const enemy = this.entities.add(createEnemy({ physics: this.physics, views: this.views, type, floor }));
    this.enemies.add(enemy);
    return enemy;
  }

  /** Bring one in from the rooftops. */
  dropIn(type: string, floor: Vector3): Enemy {
    const enemy = this.spawn(type, floor.add(new Vector3(0, this.dropHeight, 0)));
    enemy.drop();
    return enemy;
  }

  arm(enemy: Enemy, type: string): Shield {
    const shield = this.entities.add(new Shield(this.physics, this.views, type, enemy.position, enemy));
    shield.view.mesh.rotationQuaternion?.copyFrom(enemy.view.mesh.rotationQuaternion ?? Quaternion.Identity());
    return shield;
  }

  call(count: number, below: number): boolean {
    return this.onCall?.(count, below) ?? false;
  }

  thud(point: Vector3, strength: number): void {
    this.events.emit('thud', { point, strength });
  }

  crack(point: Vector3): void {
    this.events.emit('shot', { point, heavy: true });
  }

  requestShot(): boolean {
    if (this.shotTimer > 0) return false;
    this.shotTimer = SHOT_SPACING;
    return true;
  }

  update(dt: number): void {
    this.shotTimer -= dt;
    this.pathTimer -= dt;
    if (this.pathTimer <= 0) {
      this.pathTimer = PATH_INTERVAL;
      const boxes = [...this.barriers()];
      for (const e of this.entities.all) {
        if (e.kind === 'prop' && !e.held && e.mass > OBSTACLE_WEIGHT && Vector3.DistanceSquared(e.position, this.player.position) < this.reach * this.reach) boxes.push(e.getBox());
      }
      this.flow.setObstacles(boxes, AGENT_RADIUS);
      this.flow.compute(this.player.position, this.reach * 1.5);
    }
    for (const enemy of [...this.enemies]) {
      enemy.think(dt * enemy.pace, this);
      // Over the edge.
      if (enemy.position.y < -10 && enemy.alive) this.hit(enemy, Infinity);
      if (enemy.expired || enemy.disposed) this.remove(enemy);
    }
  }

  remove(enemy: Enemy): void {
    this.enemies.delete(enemy);
    this.fields.drop(enemy);
    if (!enemy.disposed) this.entities.remove(enemy);
  }

  clear(): void {
    this.enemies.clear();
    this.pathTimer = 0;
  }

  /** Is there open sky above this spot and nothing standing on it? */
  isClear(floor: Vector3): boolean {
    const up = floor.add(new Vector3(0, this.dropHeight, 0));
    return !this.physics.raycast(up, floor.add(new Vector3(0, 0.3, 0)), Layer.World | Layer.Prop | Layer.Enemy | Layer.Post);
  }
}

/** Prop mix for the stress test: only things that can be thrown. */
export const STRESS_PROPS = Object.keys(PROPS).filter((type) => {
  const { weight, blast, city } = PROPS[type];
  return !city && weight !== undefined && weight < OBSTACLE_WEIGHT && !blast && !type.endsWith('Shield');
});

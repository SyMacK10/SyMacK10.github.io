import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PROPS, type PlazaDef } from '../data';
import { vec3 } from '../core/math';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { FlowField } from '../world/FlowField';
import type { EntityWorld } from './EntityWorld';
import type { ViewFactory } from './EntityView';
import { Enemy, type EnemyContext } from './Enemy';
import type { Player } from './Player';
import type { Projectiles } from './Projectiles';

const PATH_INTERVAL = 0.25;
/** Minimum time between any two enemies opening fire. */
const SHOT_SPACING = 0.45;
/** Props heavier than this are walked around rather than pushed. */
const OBSTACLE_WEIGHT = 150;
const AGENT_RADIUS = 0.45;

interface Respawn {
  type: string;
  delay: number;
}

/** Runs all enemies: shared pathing, turn-taking on shots, and respawns. */
export class EnemyDirector implements EnemyContext {
  private readonly enemies = new Set<Enemy>();
  private respawns: Respawn[] = [];
  private pathTimer = 0;
  private shotTimer = 0;

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly views: ViewFactory,
    private readonly entities: EntityWorld,
    readonly flow: FlowField,
    readonly player: Player,
    readonly projectiles: Projectiles,
    private readonly def: PlazaDef,
  ) {}

  get list(): ReadonlySet<Enemy> {
    return this.enemies;
  }

  spawn(type: string, floor: Vector3): Enemy {
    const enemy = this.entities.add(new Enemy(this.physics, this.views, type, floor));
    this.enemies.add(enemy);
    return enemy;
  }

  spawnInitial(): void {
    for (const e of this.def.enemies) this.spawn(e.type, vec3(e.pos));
  }

  kill(enemy: Enemy): void {
    enemy.die();
    this.respawns.push({ type: enemy.type, delay: enemy.def.respawnDelay });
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
      const heavy = [...this.entities.all].filter((e) => e.kind === 'prop' && !e.held && e.mass > OBSTACLE_WEIGHT);
      this.flow.setObstacles(
        heavy.map((e) => e.getBox()),
        AGENT_RADIUS,
      );
      this.flow.compute(this.player.position);
    }
    for (const enemy of [...this.enemies]) {
      enemy.think(dt, this);
      if (enemy.expired || enemy.disposed) {
        this.enemies.delete(enemy);
        this.entities.remove(enemy);
      }
    }
    for (const r of this.respawns) r.delay -= dt;
    const due = this.respawns.filter((r) => r.delay <= 0);
    if (due.length > 0) {
      this.respawns = this.respawns.filter((r) => r.delay > 0);
      for (const r of due) this.spawn(r.type, this.pickSpawn());
    }
  }

  clear(): void {
    this.enemies.clear();
    this.respawns = [];
    this.pathTimer = 0;
  }

  /** A random spawn from the farther half, so enemies never appear on top of the player. */
  private pickSpawn(): Vector3 {
    const spawns = this.def.enemySpawns.map(vec3);
    const p = this.player.position;
    spawns.sort((a, b) => Vector3.DistanceSquared(b, p) - Vector3.DistanceSquared(a, p));
    return spawns[Math.floor(Math.random() * Math.ceil(spawns.length / 2))];
  }
}

/** Prop mix for the stress test: only things that can be thrown. */
export const STRESS_PROPS = Object.keys(PROPS).filter((type) => (PROPS[type].weight ?? Infinity) < OBSTACLE_WEIGHT);

import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { AbilitySlots, type AbilityContext } from './abilities/Ability';
import { GrabAbility } from './abilities/GrabAbility';
import { findNearestToReticle } from './abilities/targeting';
import { Cast } from './assets/Cast';
import type { Pack } from './assets/Pack';
import { CameraRig } from './camera/CameraRig';
import { Blasts } from './combat/Blasts';
import { Telegraphs } from './combat/Telegraphs';
import { EventBus, type GameEvents } from './core/events';
import { clamp, vec3, wrapAngle } from './core/math';
import { seeded } from './core/random';
import type { Tuning } from './core/tuning';
import { DISTRICT_1, ENEMIES, PLAYER, PROPS } from './data';
import { createProp, propBounds } from './entities/createProp';
import { Enemy } from './entities/Enemy';
import { EnemyDirector, STRESS_PROPS } from './entities/EnemyDirector';
import type { Entity } from './entities/Entity';
import { EntityWorld } from './entities/EntityWorld';
import { ViewFactory } from './entities/EntityView';
import { Player } from './entities/Player';
import { Projectiles } from './entities/Projectiles';
import { Shield } from './entities/Shield';
import { Feel } from './feel/Feel';
import { ASSIST_CONE, applyAimAssist, type AssistTarget } from './input/aimAssist';
import { InputManager } from './input/InputManager';
import { Modifiers } from './modifiers/Modifiers';
import { ImpactSystem } from './physics/ImpactSystem';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { Materials } from './render/Materials';
import { Run } from './run/Run';
import { layOutDistrict } from './world/District';
import { FlowField } from './world/FlowField';
import { Level, SceneryModels } from './world/Level';
import type { LevelDef } from './world/LevelDef';

/** Longest physics step. A little over 1/60 s, so a steady 60 fps never splits a frame. */
const MAX_STEP = 1 / 50;
/** Below about 12 fps the game slows down instead of taking ever more steps. */
const MAX_FRAME = 0.08;
const ASSIST_RANGE = 40;
/** The world slows as a run ends. */
const END_SPEED = 0.45;

export interface GameOptions {
  pack: Pack;
  /** Who the people are, if not those in `pack`. */
  cast?: Cast;
  /** Play in this room, with no run: for tests and experiments. */
  room?: LevelDef;
  /** Fixes the layout and the draws of the first run. */
  seed?: number;
}

/** The whole simulation. Knows nothing about the DOM, so tests run it headless. */
export class Game {
  readonly events = new EventBus<GameEvents>();
  readonly physics: PhysicsWorld;
  readonly entities = new EntityWorld();
  readonly materials: Materials;
  readonly views: ViewFactory;
  /** Shared by everything built from coloured boxes. */
  readonly surface: StandardMaterial;
  readonly player: Player;
  readonly camera: CameraRig;
  readonly director: EnemyDirector;
  readonly projectiles: Projectiles;
  readonly blasts: Blasts;
  readonly telegraphs: Telegraphs;
  readonly abilities = new AbilitySlots();
  readonly grab: GrabAbility;
  readonly modifiers: Modifiers;
  level: Level;
  /** Null in a test room. */
  run: Run | null = null;
  paused = false;
  /** Fired by the named pause action; the page decides, since it also owns the mouse pointer. */
  onPauseAction: () => void = () => this.setPaused(!this.paused);
  /** The renderer hooks in here to light each new level. */
  onLevel: ((level: Level) => void) | undefined;
  /** Runs played so far; goes up on every reset. */
  resets = 0;

  private readonly scenery: SceneryModels;
  private readonly impacts: ImpactSystem;
  private readonly feel: Feel;
  private readonly idle = new InputManager([]);
  private makeRun: (() => Run) | null = null;
  private seed: number;
  private wardenSeen = false;

  constructor(
    readonly scene: Scene,
    havok: unknown,
    readonly input: InputManager,
    readonly tuning: Tuning,
    private readonly options: GameOptions,
  ) {
    this.seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
    this.physics = new PhysicsWorld(scene, havok);
    this.materials = new Materials(scene);
    this.views = new ViewFactory(scene, options.pack, options.cast ?? new Cast(options.pack), this.materials);
    this.scenery = new SceneryModels(scene, options.pack, this.materials);
    this.surface = new StandardMaterial('surface', scene);
    this.surface.specularColor = Color3.Black();

    const def = this.plan();
    this.level = this.buildLevel(def);
    this.player = new Player(this.views, this.physics, PLAYER, vec3(def.playerStart));
    this.views.cast.onChange = (model) => {
      if (model === 'hero') this.player.look.view.restyle();
    };
    this.camera = new CameraRig(scene, this.physics, PLAYER.camera);
    this.projectiles = new Projectiles(scene, this.physics, (e, amount) => {
      // Locks are made to stop bullets.
      if (e.type !== 'lock') this.damage(e, amount);
    });
    this.blasts = new Blasts(this.entities, this.events, this.player, (e, amount, velocity) => {
      const loose = Number.isFinite(e.mass) && e.type !== 'warden' && !(e instanceof Shield && e.carried);
      if (loose && e.mass < BLAST_TUMBLE) {
        if (e instanceof Enemy) e.tumble();
        e.body.setLinearVelocity(e.velocity().add(velocity));
      }
      this.damage(e, amount);
    });
    this.telegraphs = new Telegraphs(scene);
    this.director = new EnemyDirector(
      this.physics,
      this.views,
      this.entities,
      this.buildFlow(def),
      this.player,
      this.projectiles,
      this.blasts,
      this.telegraphs,
      this.events,
    );
    this.impacts = new ImpactSystem(this.physics, this.entities, this.events, (e, amount, impact) =>
      this.onImpact(e, amount, impact.impulse, impact.other),
    );
    this.feel = new Feel(this.events, this.camera, this.player);

    const game = this;
    const context: AbilityContext = {
      player: this.player,
      camera: this.camera,
      entities: this.entities,
      physics: this.physics,
      tuning,
      events: this.events,
      get posts() {
        return game.level.def.posts;
      },
    };
    this.grab = new GrabAbility(context, PLAYER.grab);
    this.abilities.equip(0, this.grab);
    this.modifiers = new Modifiers(this);
  }

  get flow(): FlowField {
    return this.director.flow;
  }

  /** Separate from the constructor so the renderer can hook in before anything spawns. */
  start(): void {
    this.onLevel?.(this.level);
    this.populate();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.input.clearDevices();
    this.input.clearEdges();
  }

  /** Advance by one rendered frame. */
  frame(realDt: number): void {
    const dt = clamp(realDt, 0, MAX_FRAME);
    this.input.update(dt);
    if (this.input.pressed('pause')) this.onPauseAction();
    if (this.paused) {
      // Edges made while paused are dropped: a body held at pause stays held afterwards.
      this.input.clearEdges();
      return;
    }
    if (dt === 0) return;
    if (this.run && this.run.phase !== 'play') {
      this.run.updateMenu(dt);
      this.input.clearEdges();
      return;
    }
    this.applyLook(dt);
    if (this.feel.update(dt)) {
      // Hit-stop: the world freezes but the view stays live. Edges wait for the next step.
      this.camera.update(dt, this.player, this.tuning.get('cameraDistance'));
    } else {
      const time = this.run?.outcome ? dt * END_SPEED : dt;
      const steps = Math.max(1, Math.ceil(time / MAX_STEP));
      for (let i = 0; i < steps; i++) {
        this.step(time / steps);
        this.input.clearEdges();
      }
    }
    for (const entity of this.entities.all) entity.updateView(dt);
    this.player.updateView();
    if (!this.run && !this.player.alive) {
      this.events.emit('death', { kind: 'player', entity: undefined });
      this.reset();
    }
  }

  /** Start over: a new run with a new layout, or the same room again. */
  reset(): void {
    this.abilities.cancelAll();
    if (this.run) {
      this.wardenSeen ||= this.run.introduced;
      this.run.dispose();
      this.run = null;
    }
    this.modifiers.clear();
    this.director.clear();
    this.projectiles.clear();
    this.blasts.clear();
    this.telegraphs.clear();
    this.entities.clear();
    this.feel.clear();
    this.resets++;
    if (!this.options.room) {
      this.seed = (this.seed * 48271 + 11) % 2147483647;
      const def = this.plan();
      this.level.dispose();
      this.level = this.buildLevel(def);
      this.director.flow = this.buildFlow(def);
      this.onLevel?.(this.level);
    }
    this.player.reset(vec3(this.level.def.playerStart));
    this.camera.reset();
    this.populate();
  }

  spawnProp(type: string, position: Vector3, yaw = 0): Entity {
    return this.entities.add(createProp(this.physics, this.views, type, position, yaw));
  }

  /** Debug load: enemies and light props scattered over free floor near the player. */
  spawnStress(enemies = 20, props = 150): void {
    const { startZ, gateZ } = this.run?.segment ?? { startZ: -Infinity, gateZ: Infinity };
    const cells = this.flow
      .freeCells()
      .filter((c) => Vector3.Distance(c, this.player.position) > 5 && c.z > startZ && c.z < gateZ - 1);
    const take = (): Vector3 => {
      const i = Math.floor(Math.random() * cells.length);
      const cell = cells[i];
      cells[i] = cells[cells.length - 1];
      if (cells.length > 1) cells.pop();
      return cell.clone();
    };
    for (let i = 0; i < enemies; i++) this.director.spawn(STRESS_ENEMIES[i % STRESS_ENEMIES.length], take());
    for (let i = 0; i < props; i++) {
      const type = STRESS_PROPS[i % STRESS_PROPS.length];
      const { half, center } = propBounds(PROPS[type]);
      const at = take();
      at.y += half.y - center.y + 0.05;
      this.spawnProp(type, at, Math.random() * Math.PI);
    }
  }

  /** Break or kill something outright. */
  destroy(entity: Entity): void {
    this.damage(entity, Infinity);
  }

  /** Decide what the next level looks like, and how to start a run in it. */
  private plan(): LevelDef {
    const { room, pack } = this.options;
    if (room) return room;
    const random = seeded(this.seed);
    const layout = layOutDistrict(DISTRICT_1, pack, random);
    this.makeRun = () => new Run(this, layout, random, !this.wardenSeen);
    return layout.level;
  }

  private buildLevel(def: LevelDef): Level {
    return new Level(this.scene, def, this.scenery, this.surface);
  }

  private buildFlow(def: LevelDef): FlowField {
    const { radius, height } = ENEMIES.agent;
    return new FlowField(this.level.solids, def.bounds, radius + 0.05, height);
  }

  private populate(): void {
    for (const p of this.level.def.props) this.spawnProp(p.type, vec3(p.pos), p.yaw);
    this.run = this.makeRun?.() ?? null;
    this.run?.start();
    this.camera.update(1, this.player, this.tuning.get('cameraDistance'));
  }

  private step(dt: number): void {
    // A finished run plays itself out without the player.
    const input = this.run?.outcome ? this.idle : this.input;
    this.modifiers.update(dt);
    this.player.update(dt, input, this.camera.yaw);
    this.camera.update(dt, this.player, this.tuning.get('cameraDistance'));
    this.abilities.update(dt, input);
    this.run?.update(dt);
    this.director.update(dt);
    for (const entity of this.entities.all) entity.update(dt);
    this.impacts.beforeStep();
    this.physics.step(dt);
    this.impacts.afterStep();
    this.projectiles.update(dt, this.player);
    this.telegraphs.update(dt);
    this.blasts.update(dt);
  }

  private onImpact(e: Entity, amount: number, impulse: number, other: Entity | undefined): void {
    // Two agents hanging on to each other are pressed together all the way, and the lower one scrapes the floor.
    const { partner } = this.grab.cling;
    if ((e.held && other?.held) || (e === partner && !other)) return;
    if (e instanceof Enemy) {
      // Landing from a roof is how they arrive.
      if (e.state === 'drop' && !other) return;
      if (!e.held && impulse / e.mass > e.def.knockdownSpeed) e.tumble();
      if (ranInto(e, other)) return;
    }
    if (e instanceof Shield && other) e.takeBlow(impulse, other.position);
    if (e.type === 'lock' && !other?.thrown) return;
    this.damage(e, amount);
  }

  private damage(entity: Entity, amount: number): void {
    if (!entity.damage(amount)) return;
    const { center } = entity;
    if (entity instanceof Enemy) entity.die();
    this.events.emit('death', { kind: entity.kind, entity });
    const blast = blastOf(entity);
    if (blast) {
      this.blasts.add({ point: center, ...blast, color: 'fire', hurtsPlayer: blast.damage * BLAST_TO_PLAYER, delay: 0.09, ignore: entity });
    }
    if (!(entity instanceof Enemy)) this.entities.remove(entity);
  }

  private applyLook(dt: number): void {
    const { look, move } = this.input;
    if (this.run?.outcome) {
      this.camera.look(0, 0, dt);
      return;
    }
    if (this.input.device !== 'gamepad') {
      this.camera.look(look.x, look.y, dt);
      return;
    }
    const acting = Math.hypot(move.x, move.y) > 0 || look.x !== 0 || look.y !== 0;
    const out = applyAimAssist(look, this.assistTarget(), this.tuning.get('aimAssist'), acting, dt);
    this.camera.look(out.x, out.y, dt);
  }

  /** While carrying, help aim at enemies and locks; empty-handed, at anything that can be lifted. */
  private assistTarget(): AssistTarget | null {
    const { camera, grab } = this;
    const candidates = [...this.entities.all].filter(
      (e) =>
        e.alive &&
        !e.held &&
        ((e.kind === 'enemy' && e.type !== 'warden') || (grab.held ? e.type === 'lock' : grab.canLift(e))),
    );
    const hit = findNearestToReticle(
      candidates,
      {
        origin: camera.position,
        direction: camera.forward,
        player: this.player.position,
        range: grab.held ? ASSIST_RANGE : this.tuning.get('grabRange'),
        cone: ASSIST_CONE,
      },
      this.physics,
    );
    if (!hit) return null;
    const to = hit.entity.getBox().center.subtract(camera.position);
    return {
      angle: hit.angle,
      yawError: wrapAngle(Math.atan2(to.x, to.z) - camera.yaw),
      pitchError: Math.atan2(to.y, Math.hypot(to.x, to.z)) - camera.pitch,
    };
  }
}

/** Blasts throw anything lighter than this off its feet. */
const BLAST_TUMBLE = 250;
/** The player takes a share of what enemies do. */
const BLAST_TO_PLAYER = 0.16;
const STRESS_ENEMIES = ['agent', 'agent', 'drone', 'agent', 'riot'];

/** Running into things on its own two feet does not hurt; being thrown into them, or hit by them, does. */
function ranInto(e: Enemy, other: Entity | undefined): boolean {
  if (e.state !== 'stand') return false;
  if (!other) return true;
  if (other.kind !== 'prop' || other.thrown) return false;
  // A boss ploughs through furniture, and what it kicked may come back at it.
  return e.def.boss !== undefined || other.lastVelocity.lengthSquared() < e.lastVelocity.lengthSquared();
}

function blastOf(entity: Entity): { radius: number; damage: number } | undefined {
  return entity instanceof Enemy ? entity.def.blast : PROPS[entity.type]?.blast;
}

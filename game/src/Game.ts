import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { AbilitySlots, type AbilityContext } from './abilities/Ability';
import { GrabAbility } from './abilities/GrabAbility';
import { findNearestToReticle } from './abilities/targeting';
import { CameraRig } from './camera/CameraRig';
import { EventBus, type GameEvents } from './core/events';
import { clamp, vec3, wrapAngle } from './core/math';
import type { Tuning } from './core/tuning';
import { ENEMIES, PLAYER, PLAZA, PROPS } from './data';
import { createProp, propBounds } from './entities/createProp';
import { Enemy } from './entities/Enemy';
import { EnemyDirector, STRESS_PROPS } from './entities/EnemyDirector';
import type { Entity } from './entities/Entity';
import { EntityWorld } from './entities/EntityWorld';
import { ViewFactory } from './entities/EntityView';
import { Player } from './entities/Player';
import { Projectiles } from './entities/Projectiles';
import { Feel } from './feel/Feel';
import { ASSIST_CONE, applyAimAssist, type AssistTarget } from './input/aimAssist';
import type { InputManager } from './input/InputManager';
import { ImpactSystem } from './physics/ImpactSystem';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { FlowField } from './world/FlowField';
import { Plaza } from './world/Plaza';

/** Longest physics step. A little over 1/60 s, so a steady 60 fps never splits a frame. */
const MAX_STEP = 1 / 50;
/** Below about 12 fps the game slows down instead of taking ever more steps. */
const MAX_FRAME = 0.08;
const ASSIST_RANGE = 40;

/** The whole simulation. Knows nothing about the DOM, so tests run it headless. */
export class Game {
  readonly events = new EventBus<GameEvents>();
  readonly physics: PhysicsWorld;
  readonly entities = new EntityWorld();
  readonly views: ViewFactory;
  readonly plaza: Plaza;
  readonly player: Player;
  readonly camera: CameraRig;
  readonly director: EnemyDirector;
  readonly projectiles: Projectiles;
  readonly abilities = new AbilitySlots();
  readonly grab: GrabAbility;
  paused = false;
  /** Fired by the named pause action; the page decides, since it also owns the mouse pointer. */
  onPauseAction: () => void = () => this.setPaused(!this.paused);
  /** Rooms played so far; goes up on every reset. */
  resets = 0;

  private readonly impacts: ImpactSystem;
  private readonly feel: Feel;
  private readonly flow: FlowField;

  constructor(
    readonly scene: Scene,
    havok: unknown,
    readonly input: InputManager,
    readonly tuning: Tuning,
  ) {
    this.physics = new PhysicsWorld(scene, havok);
    this.views = new ViewFactory(scene);
    this.plaza = new Plaza(scene, PLAZA);
    const grunt = ENEMIES.grunt;
    this.flow = new FlowField(this.plaza.solids, PLAZA.halfSize, grunt.radius + 0.05, grunt.height);
    this.player = new Player(scene, this.physics, PLAYER, vec3(PLAZA.playerStart));
    this.camera = new CameraRig(scene, this.physics, PLAYER.camera);
    this.projectiles = new Projectiles(scene, this.physics, this.entities, (e, amount) => this.damage(e, amount));
    this.director = new EnemyDirector(
      this.physics,
      this.views,
      this.entities,
      this.flow,
      this.player,
      this.projectiles,
      PLAZA,
    );
    this.impacts = new ImpactSystem(this.physics, this.entities, this.events, (e, amount, { impulse }) => {
      if (e instanceof Enemy && !e.held && impulse / e.mass > e.def.knockdownSpeed) e.tumble();
      this.damage(e, amount);
    });
    this.feel = new Feel(this.events, this.camera, this.player);

    const context: AbilityContext = {
      player: this.player,
      camera: this.camera,
      entities: this.entities,
      physics: this.physics,
      tuning,
      events: this.events,
    };
    this.grab = new GrabAbility(context, PLAYER.grab);
    this.abilities.equip(0, this.grab);
  }

  /** Separate from the constructor so the renderer can hook in before anything spawns. */
  start(): void {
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
    this.applyLook(dt);
    if (this.feel.update(dt)) {
      // Hit-stop: the world freezes but the view stays live. Edges wait for the next step.
      this.camera.update(dt, this.player, this.tuning.get('cameraDistance'));
    } else {
      const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
      for (let i = 0; i < steps; i++) {
        this.step(dt / steps);
        this.input.clearEdges();
      }
    }
    for (const entity of this.entities.all) entity.updateView(dt);
    if (!this.player.alive) {
      this.events.emit('death', { kind: 'player', entity: undefined });
      this.reset();
    }
  }

  /** Put the room back to its starting state. */
  reset(): void {
    this.abilities.cancelAll();
    this.director.clear();
    this.projectiles.clear();
    this.entities.clear();
    this.feel.clear();
    this.player.reset();
    this.camera.reset();
    this.resets++;
    this.populate();
  }

  spawnProp(type: string, position: Vector3, yaw = 0): Entity {
    return this.entities.add(createProp(this.physics, this.views, type, position, yaw));
  }

  /** Debug load: enemies and light props scattered over free floor. */
  spawnStress(enemies = 20, props = 150): void {
    const cells = this.flow
      .freeCells()
      .filter((c) => Vector3.Distance(c, this.player.position) > 5);
    const take = (): Vector3 => {
      const i = Math.floor(Math.random() * cells.length);
      const cell = cells[i];
      cells[i] = cells[cells.length - 1];
      if (cells.length > 1) cells.pop();
      return cell.clone();
    };
    for (let i = 0; i < enemies; i++) this.director.spawn('grunt', take());
    for (let i = 0; i < props; i++) {
      const type = STRESS_PROPS[i % STRESS_PROPS.length];
      const { half, center } = propBounds(PROPS[type]);
      const at = take();
      at.y += half.y - center.y + 0.05;
      this.spawnProp(type, at, Math.random() * Math.PI);
    }
  }

  private populate(): void {
    for (const p of PLAZA.props) this.spawnProp(p.type, vec3(p.pos), p.yaw);
    this.director.spawnInitial();
    this.camera.update(1, this.player, this.tuning.get('cameraDistance'));
  }

  private step(dt: number): void {
    this.player.update(dt, this.input, this.camera.yaw);
    this.camera.update(dt, this.player, this.tuning.get('cameraDistance'));
    this.abilities.update(dt, this.input);
    this.director.update(dt);
    for (const entity of this.entities.all) entity.update(dt);
    this.impacts.beforeStep();
    this.physics.step(dt);
    this.impacts.afterStep();
    this.projectiles.update(dt, this.player);
  }

  private damage(entity: Entity, amount: number): void {
    if (!entity.damage(amount)) return;
    this.events.emit('death', { kind: entity.kind, entity });
    if (entity instanceof Enemy) this.director.kill(entity);
    else this.entities.remove(entity);
  }

  private applyLook(dt: number): void {
    const { look, move } = this.input;
    if (this.input.device !== 'gamepad') {
      this.camera.look(look.x, look.y, dt);
      return;
    }
    const acting = Math.hypot(move.x, move.y) > 0 || look.x !== 0 || look.y !== 0;
    const out = applyAimAssist(look, this.assistTarget(), this.tuning.get('aimAssist'), acting, dt);
    this.camera.look(out.x, out.y, dt);
  }

  /** While carrying, help aim at enemies; empty-handed, at anything that can be lifted. */
  private assistTarget(): AssistTarget | null {
    const { camera, grab } = this;
    const candidates = [...this.entities.all].filter(
      (e) => e.alive && !e.held && (e.kind === 'enemy' || (!grab.held && grab.canLift(e))),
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

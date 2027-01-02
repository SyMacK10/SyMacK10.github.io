import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { AbilitySlots, type Ability, type AbilityContext } from './abilities/Ability';
import { Attunement } from './abilities/Attunement';
import { BoltAbility } from './abilities/BoltAbility';
import { BurstAbility } from './abilities/BurstAbility';
import { CastAbility } from './abilities/CastAbility';
import { CataclysmAbility } from './abilities/CataclysmAbility';
import { DashAbility } from './abilities/DashAbility';
import { GrabAbility } from './abilities/GrabAbility';
import { HoverAbility } from './abilities/HoverAbility';
import { SingularityAbility } from './abilities/SingularityAbility';
import { StopAbility } from './abilities/StopAbility';
import { StrikeAbility } from './abilities/StrikeAbility';
import { SurgeAbility } from './abilities/SurgeAbility';
import { TempoAbility } from './abilities/TempoAbility';
import { findNearestToReticle } from './abilities/targeting';
import { Cast } from './assets/Cast';
import type { Pack } from './assets/Pack';
import { CameraRig } from './camera/CameraRig';
import { Beams } from './combat/Beams';
import { Blasts } from './combat/Blasts';
import { Bolts } from './combat/Bolts';
import { Fields } from './combat/Fields';
import { Ground } from './combat/Ground';
import { Telegraphs } from './combat/Telegraphs';
import { EventBus, type GameEvents } from './core/events';
import { clamp, vec3, wrapAngle } from './core/math';
import { seeded } from './core/random';
import type { Tuning } from './core/tuning';
import { DISTRICTS, ENEMIES, PLAYER, PROPS, TOP_TIER, TREES, type Theme, type TreeId } from './data';
import { Boss } from './entities/Boss';
import { Cargo } from './entities/Cargo';
import { createProp, propBounds } from './entities/createProp';
import { Enemy } from './entities/Enemy';
import { EnemyDirector, STRESS_PROPS } from './entities/EnemyDirector';
import type { Entity } from './entities/Entity';
import { EntityWorld } from './entities/EntityWorld';
import { ViewFactory } from './entities/EntityView';
import { Player } from './entities/Player';
import { Projectiles } from './entities/Projectiles';
import { Shield } from './entities/Shield';
import { Warden } from './entities/Warden';
import { Feel } from './feel/Feel';
import { ASSIST_CONE, applyAimAssist, type AssistTarget } from './input/aimAssist';
import { InputManager } from './input/InputManager';
import { LockOn } from './input/LockOn';
import { CityLife } from './city/CityLife';
import { CityLooks } from './city/CityLooks';
import { Escape, type Before } from './city/Escape';
import { PLACES } from './city/places';
import { Crowd } from './city/Crowd';
import { Modifiers } from './modifiers/Modifiers';
import { ImpactSystem } from './physics/ImpactSystem';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { Materials } from './render/Materials';
import { Coach } from './run/Coach';
import type { Day } from './run/Day';
import { Profile } from './run/Profile';
import { Run } from './run/Run';
import { layOutDistrict, type DistrictLayout } from './world/District';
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
/** Props that fall off the edge of the world are gone. */
const ABYSS = -12;
/** Height of hanging cargo, and of the hook above it. */
const CARGO_HEIGHT = 5.4;
const HOOK_HEIGHT = 7.2;
const BEAM_HEIGHT = 8.8;

export interface GameOptions {
  pack: Pack;
  /** Who the people are, if not those in `pack`. */
  cast?: Cast;
  /** Play in this room, with no run: for tests and experiments. */
  room?: LevelDef;
  /** Fixes the layout and the draws of the first run. */
  seed?: number;
  /** Progress that outlasts a run. With it come the scenes before a run and the lab after; without, runs just repeat. */
  profile?: Profile;
  /** Teach the controls as they are needed, and begin the very first run with the walk before it. */
  guided?: boolean;
  /** Ask at the start of each day which of the power trees it is to be. */
  choice?: boolean;
}

/** The whole simulation. Knows nothing about the DOM, so tests run it headless. */
export class Game {
  readonly events = new EventBus<GameEvents>();
  readonly physics: PhysicsWorld;
  readonly entities = new EntityWorld();
  readonly materials: Materials;
  readonly views: ViewFactory;
  readonly player: Player;
  readonly camera: CameraRig;
  readonly director: EnemyDirector;
  readonly projectiles: Projectiles;
  readonly blasts: Blasts;
  readonly telegraphs: Telegraphs;
  readonly beams: Beams;
  readonly fields: Fields;
  /** Places where time crawls. */
  readonly lulls: Fields;
  readonly ground: Ground;
  readonly bolts: Bolts;
  readonly profile: Profile;
  readonly abilities = new AbilitySlots();
  readonly grab: GrabAbility;
  readonly burst: BurstAbility;
  readonly hover: HoverAbility;
  readonly singularity: SingularityAbility;
  readonly strike: StrikeAbility;
  readonly tempo: TempoAbility;
  readonly stop: StopAbility;
  readonly cataclysm: CataclysmAbility;
  readonly attunement = new Attunement();
  readonly modifiers: Modifiers;
  readonly lockOn: LockOn;
  /** Null unless the game is guided. */
  readonly coach: Coach | null;
  level: Level;
  /** Whose powers the player has. */
  tree: TreeId = 'gravity';
  /** How far up that tree, from 1. */
  tier = 1;
  /** A day across the districts. Null in a test room and in the city. */
  run: Run | null = null;
  /** A day in the city, or the part of it that is spent here. Null anywhere else. */
  escape: Escape | null = null;
  paused = false;
  /** Called instead of a step while paused, with this frame's input. */
  onPaused: ((dt: number) => void) | undefined;
  /** Fired by the named pause action; the page decides, since it also owns the mouse pointer. */
  onPauseAction: () => void = () => this.setPaused(!this.paused);
  /** The renderer hooks in here to light each new level. */
  onLevel: ((level: Level) => void) | undefined;
  /** The day goes on elsewhere, which takes a moment: `go` builds that place. */
  onTravel: ((name: string, go: () => void) => void) | undefined;
  /** Runs played so far; goes up on every reset. */
  resets = 0;

  /** Null until there is a city to look at. */
  cityLooks: CityLooks | null = null;
  /** Traffic, trains and people, while the player is in the city. */
  life: CityLife | null = null;

  /** Draws the people in the street. Kept once built. */
  private crowd: Crowd | null = null;
  private readonly scenery: SceneryModels;
  private readonly impacts: ImpactSystem;
  private readonly feel: Feel;
  /** The four of each tree, first to last tier. */
  private readonly powers: Record<TreeId, Ability[]>;
  private readonly idle = new InputManager([]);
  private layout: DistrictLayout | null = null;
  private random = seeded(1);
  private seed: number;
  private room: LevelDef | null;
  /** Where every day in the city begins. */
  private home: LevelDef | null;
  private before: Before | null = null;
  /** A day in the city has just ended, and starts over. */
  private again = false;

  constructor(
    readonly scene: Scene,
    havok: unknown,
    readonly input: InputManager,
    readonly tuning: Tuning,
    private readonly options: GameOptions,
  ) {
    this.room = this.home = options.room ?? null;
    this.seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
    this.profile = options.profile ?? new Profile();
    this.physics = new PhysicsWorld(scene, havok);
    this.materials = new Materials(scene);
    this.views = new ViewFactory(scene, options.pack, options.cast ?? new Cast(options.pack), this.materials);
    this.scenery = new SceneryModels(scene, options.pack, this.materials);

    const def = this.plan(0);
    this.level = this.buildLevel(def);
    this.player = new Player(this.views, this.physics, PLAYER, vec3(def.playerStart));
    this.player.onHurt = (amount) => this.events.emit('hurt', { amount });
    this.player.onMove = (what, speed) => this.events.emit(what, { point: this.player.position.clone(), speed });
    this.views.cast.onChange = (model) => {
      if (model === 'hero') this.player.look.view.restyle();
    };
    this.camera = new CameraRig(scene, this.physics, PLAYER.camera);
    this.projectiles = new Projectiles(scene, this.physics, (e, amount) => {
      if (!armoured(e)) this.damage(e, amount);
    });
    this.blasts = new Blasts(this.entities, this.events, this.player, (e, amount, velocity) => {
      const loose = Number.isFinite(e.mass) && !(e instanceof Warden || e instanceof Boss) && !(e instanceof Shield && e.carried);
      if (loose && e.mass < BLAST_TUMBLE) {
        if (e instanceof Enemy) e.tumble();
        e.body.setLinearVelocity(e.velocity().add(velocity));
      }
      this.damage(e, amount);
    });
    this.telegraphs = new Telegraphs(scene);
    this.projectiles.onFire = (from) => this.events.emit('shot', { point: from.clone(), heavy: false });
    this.telegraphs.onAdd = (ground, kind) => this.events.emit('warning', { point: ground.clone(), memory: kind === 'memory' });
    this.beams = new Beams(scene);
    this.fields = new Fields(scene);
    this.lulls = new Fields(scene, TIME, 'lull');
    this.bolts = new Bolts(scene, this.physics);
    const hit = (e: Entity, amount: number) => this.hit(e, amount);
    this.ground = new Ground(this.physics, this.entities, this.player, this.blasts, this.beams, this.events, hit, (id) => this.modifiers.has(id));
    this.director = new EnemyDirector(
      this.physics,
      this.views,
      this.entities,
      this.buildFlow(def),
      this.player,
      this.projectiles,
      this.blasts,
      this.telegraphs,
      this.beams,
      this.fields,
      hit,
      this.events,
    );
    this.director.hides = (p) => this.ground.hides(p);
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
      projectiles: this.projectiles,
      blasts: this.blasts,
      beams: this.beams,
      has: (id) => this.modifiers.has(id),
      spawnProp: (type, position) => this.spawnProp(type, position),
      lulls: this.lulls,
      ground: this.ground,
      bolts: this.bolts,
      hit,
      get blocked() {
        return game.suppressed;
      },
      get locked() {
        return game.lockOn.target;
      },
      get posts() {
        return game.level.def.posts;
      },
    };
    this.grab = new GrabAbility(context, PLAYER.grab);
    this.burst = new BurstAbility(context, this.grab);
    this.hover = new HoverAbility(context);
    this.singularity = new SingularityAbility(context);
    this.strike = new StrikeAbility(context);
    this.tempo = new TempoAbility(context);
    this.stop = new StopAbility(context);
    this.cataclysm = new CataclysmAbility(context, this.attunement);
    const element = this.attunement;
    this.powers = {
      gravity: [this.grab, this.burst, this.hover, this.singularity],
      time: [this.strike, this.tempo, new DashAbility(context), this.stop],
      elements: [new BoltAbility(context, element), new CastAbility(context, element), new SurgeAbility(context, element), this.cataclysm],
    };
    this.projectiles.paceAt = (p) => this.tempo.paceAt(p);
    this.modifiers = new Modifiers(this);
    this.lockOn = new LockOn(this);
    this.coach = options.guided ? new Coach(this) : null;
    this.setTier(1);
  }

  /** Every tier adds to those before it. */
  setTier(tier: number): void {
    this.tier = clamp(tier, 1, TOP_TIER);
    const { maxLift = 0, hands = 1 } = TREES.gravity.tiers[this.tier - 1];
    this.grab.maxLift = maxLift;
    this.grab.hands = hands;
    // One element with the first two tiers, another with each that follows.
    this.attunement.learn(this.tier - 1);
    this.powers[this.tree].forEach((ability, i) => {
      const wanted = i < this.tier ? ability : null;
      if (this.abilities.get(i) !== wanted) this.abilities.equip(i, wanted);
    });
  }

  /** Other powers than before, as far up as the player has come. */
  setTree(tree: TreeId): void {
    this.tree = tree;
    this.setTier(this.tier);
  }

  /** Whether a day begins with a choice between the trees. */
  get choosy(): boolean {
    return this.options.choice === true;
  }

  /** What kind of place this is, for light and sky. */
  get theme(): Theme {
    return this.level.def.theme ?? this.layout?.def.theme ?? 'street';
  }

  /** Whatever day this is; null where there is nothing to win or lose. */
  get day(): Day | null {
    return this.run ?? this.escape;
  }

  /** Powers do not work where the player is standing. */
  get suppressed(): boolean {
    return this.fields.covers(this.player.position);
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
    // Whatever was pressed belongs to the menu, not to what comes after it.
    this.input.clearDevices();
    this.input.clearEdges();
  }

  /** Advance by one rendered frame. */
  frame(realDt: number): void {
    const dt = clamp(realDt, 0, MAX_FRAME);
    this.input.update(dt);
    if (this.input.pressed('pause')) this.onPauseAction();
    if (this.paused) {
      this.onPaused?.(dt);
      // Edges made while paused are dropped: a body held at pause stays held afterwards.
      this.input.clearEdges();
      return;
    }
    if (dt === 0) return;
    const { day } = this;
    if (day && day.phase !== 'play' && day.phase !== 'prologue') {
      day.updateMenu(dt);
      if (day.phase === 'wake' || day.phase === 'tree') {
        for (const entity of this.entities.all) entity.updateView(dt);
        this.life?.show();
      }
      this.input.clearEdges();
      return;
    }
    if (this.input.pressed('lock') && day?.phase !== 'prologue') this.lockOn.toggle();
    if (this.tree === 'elements' && day?.phase !== 'prologue') this.attune();
    this.applyLook(dt);
    // While the world stands still there is nothing to stop.
    if (this.feel.update(dt) && this.player.world > 0) {
      // Hit-stop: the world freezes but the view stays live. Edges wait for the next step.
      this.camera.update(dt, this.player, this.tuning.get('cameraDistance'));
    } else {
      const time = this.day?.settled ? dt * END_SPEED : dt * this.modifiers.pace;
      const steps = Math.max(1, Math.ceil(time / MAX_STEP));
      for (let i = 0; i < steps; i++) {
        this.step(time / steps);
        this.input.clearEdges();
      }
    }
    for (const entity of this.entities.all) entity.updateView(dt);
    this.player.updateView();
    this.life?.show();
    if (!this.day && !this.player.alive) {
      this.events.emit('death', { kind: 'player', entity: undefined });
      this.reset();
    }
  }

  /** Start over: a new run with a new layout, the one that belongs to `seed`, or the same room again. */
  reset(seed?: number): void {
    this.again = Boolean(this.escape?.outcome);
    this.abilities.cancelAll();
    this.day?.dispose();
    this.run = this.escape = null;
    this.clear();
    this.modifiers.clear();
    this.stop.refill();
    this.cataclysm.refill();
    this.resets++;
    if (this.room) {
      if (this.home && this.room !== this.home) {
        this.room = this.home;
        this.load(this.plan(0));
      }
      this.setTier(this.room.tier ?? this.tier);
    } else {
      this.setTier(1);
      this.seed = seed ?? (this.seed * 48271 + 11) % 2147483647;
      this.load(this.plan(0));
    }
    this.player.reset(vec3(this.level.def.playerStart));
    this.camera.reset();
    this.populate();
  }

  /** Leave the runs for this place, where there is none, or come back to them with null. */
  visit(room: LevelDef | null): void {
    if (room === this.room) return;
    this.room = this.home = room;
    if (room) this.load(this.plan(0));
    this.reset();
  }

  /** On to another district, keeping everything the run has gathered. */
  travel(district: number): void {
    if (!this.run) return;
    this.abilities.cancelAll();
    this.clear();
    this.modifiers.refresh();
    this.load(this.plan(district));
    this.player.reset(vec3(this.level.def.playerStart));
    this.camera.reset();
    this.populate(district);
  }

  /** On to another part of the city, keeping everything the day has gathered. */
  moveOn(place: string): void {
    const { escape } = this;
    const { name, layOut } = PLACES[place];
    if (!escape) return;
    if (!this.onTravel) {
      this.arrive(escape, layOut());
      return;
    }
    this.setPaused(true);
    this.onTravel(name, () => this.arrive(escape, layOut()));
  }

  private arrive(escape: Escape, room: LevelDef): void {
    this.abilities.cancelAll();
    escape.dispose();
    this.before = escape;
    this.escape = null;
    this.clear();
    this.modifiers.refresh();
    this.room = room;
    this.setTier(room.tier ?? this.tier);
    this.load(room);
    this.player.reset(vec3(room.playerStart));
    this.camera.reset();
    this.populate();
    this.before = null;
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

  hit(entity: Entity, amount: number): void {
    if (!entity.disposed) this.damage(entity, amount);
  }

  /** Decide what the next level looks like. */
  private plan(district: number): LevelDef {
    const { pack } = this.options;
    if (this.room) {
      this.layout = null;
      return this.room;
    }
    if (district === 0) this.random = seeded(this.seed);
    this.layout = layOutDistrict(DISTRICTS[district], pack, this.random);
    return this.layout.level;
  }

  /** Everything that moves goes; the run and its picks stay. */
  private clear(): void {
    this.life?.dispose();
    this.life = null;
    this.director.clear();
    this.projectiles.clear();
    this.blasts.clear();
    this.telegraphs.clear();
    this.fields.clear();
    this.tempo.clear();
    this.lulls.clear();
    this.ground.clear();
    this.bolts.clear();
    this.beams.clear();
    this.entities.clear();
    this.feel.clear();
    this.lockOn.clear();
  }

  private load(def: LevelDef): void {
    this.level.dispose();
    this.level = this.buildLevel(def);
    this.director.flow = this.buildFlow(def);
    this.onLevel?.(this.level);
  }

  private buildLevel(def: LevelDef): Level {
    return new Level(this.scene, def, this.scenery, this.materials.surface, () => (this.cityLooks ??= new CityLooks(this.scene, this.materials)));
  }

  private buildFlow(def: LevelDef): FlowField {
    const { radius, height } = ENEMIES.agent;
    return new FlowField(this.level.solids, def.bounds, radius + 0.05, height);
  }

  private populate(district = 0): void {
    const { def } = this.level;
    const { profile, player } = this;
    player.upgrade(profile.level('health') * HEALTH_STEP, 1 + profile.level('dodge'), profile.level('mend') * MEND_STEP);
    player.heal(Infinity);
    for (const p of def.props) this.spawnProp(p.type, vec3(p.pos), p.yaw);
    for (const [x, z, yaw] of def.hoists ?? []) this.hang(x, z, yaw);
    this.director.dropHeight = Math.min(DROP_HEIGHT, def.ceiling - 1.6);
    this.director.reach = def.city?.blocks ? CITY_REACH : Infinity;
    if (def.city && this.level.city) this.life = new CityLife(this, def.city, this.level.city, this.people());
    if (def.city?.place && this.life && this.level.city?.works) {
      this.escape = new Escape(this, seeded(this.seed + this.resets), this.options.profile !== undefined, def.city.place, def.city, this.life, this.level.city.works, this.again, this.before);
    }
    if (this.layout) {
      this.run ??= new Run(this, this.random, this.options.profile !== undefined, this.options.guided);
      this.run.arrive(this.layout, district);
    }
    this.camera.update(1, player, this.tuning.get('cameraDistance'));
    // Let everyone find their feet before they are looked at.
    if (this.day?.phase === 'wake' || this.day?.phase === 'tree') this.settle();
  }

  private people(): Crowd {
    if (!this.crowd) {
      this.crowd = new Crowd(this.scene, this.views.cast, this.materials);
      for (const mesh of this.crowd.casters) this.views.onCaster?.(mesh);
    }
    return this.crowd;
  }

  settle(): void {
    for (let i = 0; i < SETTLE_STEPS; i++) {
      this.physics.step(1 / 60);
      for (const entity of this.entities.all) entity.update(1 / 60);
    }
  }

  private hang(x: number, z: number, yaw: number): void {
    const cargo = this.entities.add(new Cargo(this.physics, this.views, new Vector3(x, CARGO_HEIGHT, z), yaw));
    const hook = this.spawnProp('hook', new Vector3(x, HOOK_HEIGHT, z));
    const cable = this.views.prop('cable', { model: 'cable' }, new Vector3(x, (HOOK_HEIGHT + BEAM_HEIGHT) / 2, z));
    cable.mesh.scaling.y = BEAM_HEIGHT - HOOK_HEIGHT;
    cargo.hangFrom(hook, cable);
  }

  private step(dt: number): void {
    // A finished run plays itself out without the player.
    const { prologue } = this.day ?? {};
    const input = this.day?.settled || prologue ? this.idle : this.input;
    // Before the powers there is only walking.
    this.idle.move.x = this.input.move.x * (prologue?.pace ?? 0);
    this.idle.move.y = this.input.move.y * (prologue?.pace ?? 0);
    const { player } = this;
    // The world's own time: slower than the player's, or none at all.
    const world = this.stop.active ? 0 : this.tempo.world;
    player.world = world;
    if (world > 0) this.beams.begin();
    this.modifiers.update(dt);
    player.update(dt, input, this.camera.yaw, this.camera.pitch);
    this.camera.update(dt, player, this.tuning.get('cameraDistance'));
    this.fields.update(dt * world);
    this.lulls.update(dt);
    this.abilities.update(dt, input, this.suppressed);
    this.coach?.update(dt);
    if (world > 0) this.turn(dt * world);
  }

  /** Everything but the player. */
  private turn(dt: number): void {
    const { tempo } = this;
    this.day?.update(dt);
    this.life?.update(dt);
    this.director.update(dt);
    const lull = tempo.lulls.length > 0;
    for (const entity of [...this.entities.all]) {
      if (lull || entity.pace !== 1) entity.setPace(steady(entity, tempo.paceAt(entity.center)));
      entity.update(dt * entity.pace);
      if (entity.kind === 'prop' && entity.position.y < ABYSS && !entity.held) this.entities.remove(entity);
    }
    this.impacts.beforeStep();
    this.physics.step(dt);
    this.impacts.afterStep();
    this.projectiles.update(dt, this.player);
    this.bolts.update(dt);
    this.telegraphs.update(dt);
    this.blasts.update(dt);
    this.ground.update(dt);
    this.beams.end();
  }

  /** The next element, or the one with that number. */
  private attune(): void {
    const { input, attunement } = this;
    const before = attunement.now;
    if (input.pressed('turn')) attunement.turn();
    for (const [i, action] of (['choose1', 'choose2', 'choose3'] as const).entries()) if (input.pressed(action)) attunement.choose(i);
    if (attunement.now !== before) this.events.emit('attune', { element: attunement.now });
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
    if ((armoured(e) || e instanceof Warden) && !other?.thrown) return;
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
    if (this.day?.settled || this.day?.prologue?.awake === false) {
      this.camera.look(0, 0, dt);
      return;
    }
    if (this.lockOn.target) {
      const turn = this.lockOn.steer(look, dt);
      this.camera.look(turn.x, turn.y, dt);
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

  /** While carrying, help aim at enemies and locks; empty-handed, at anything that can be lifted. Other powers have no use for furniture. */
  private assistTarget(): AssistTarget | null {
    const { camera, grab, tree } = this;
    const aims = grab.held !== null || tree !== 'gravity';
    const candidates = [...this.entities.all].filter(
      (e) =>
        e.alive &&
        !e.held &&
        (e.kind === 'enemy' || (aims ? armoured(e) : grab.canLift(e))),
    );
    const hit = findNearestToReticle(
      candidates,
      {
        origin: camera.position,
        direction: camera.forward,
        player: this.player.position,
        range: tree === 'time' ? STRIKE_RANGE : aims ? ASSIST_RANGE : this.tuning.get('grabRange'),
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

/** The colour of slow time. */
const TIME = new Color3(0.38, 0.88, 1);
const STRIKE_RANGE = 13;
/** The great ones are slowed, but never as good as stopped. */
const STEADY = 0.5;
const steady = (e: Entity, pace: number): number => (e instanceof Boss || e instanceof Warden ? Math.max(STEADY, pace) : pace);

/** What each level of a lab upgrade is worth. */
const HEALTH_STEP = 15;
const MEND_STEP = 0.2;
/** Reinforcements appear at roof height, where there is a sky. */
const DROP_HEIGHT = 15;
const SETTLE_STEPS = 12;
const CITY_REACH = 72;

/** Locks and hooks are made to stop bullets, and do not mind being bumped into. */
const armoured = (e: Entity): boolean => PROPS[e.type]?.armoured ?? false;

/** Blasts throw anything lighter than this off its feet. */
const BLAST_TUMBLE = 250;
/** The player takes a share of what enemies do. */
const BLAST_TO_PLAYER = 0.16;
const STRESS_ENEMIES = ['agent', 'agent', 'drone', 'agent', 'riot'];

/** Running into things on its own two feet does not hurt; being thrown into them, or hit by them, does. */
function ranInto(e: Enemy, other: Entity | undefined): boolean {
  if (e.state !== 'stand') return false;
  if (!other) return true;
  if (other.thrown) return false;
  // A boss ploughs through furniture and its own people, and what it kicked may come back at it.
  if (e.def.boss) return true;
  return other.kind === 'prop' && other.lastVelocity.lengthSquared() < e.lastVelocity.lengthSquared();
}

function blastOf(entity: Entity): { radius: number; damage: number } | undefined {
  return entity instanceof Enemy ? entity.def.blast : PROPS[entity.type]?.blast;
}

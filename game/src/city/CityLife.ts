import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { seeded } from '../core/random';
import { EntityView } from '../entities/EntityView';
import type { Game } from '../Game';
import type { Crowd } from './Crowd';
import type { Glow } from './dressing';
import type { CityPlan } from './plan';
import type { CityView } from './CityView';
import { signalLamps, signalPosts } from './posts';
import { Railway, type Rails } from './Railway';
import { Sight } from './Sight';
import { Signals, type Axis, type Light } from './Signals';
import { coat, Traffic, type Obstacle } from './Traffic';
import { Vehicle } from './Vehicle';
import { Walkers, type Walker } from './Walkers';

const NO_RAILS: Rails = { top: 0, tracks: [], west: 0, east: 0, speed: 1 };
/** Cars parked closer than this to where anyone's way ends are only looked at. */
const EDGE = 3;
/** Agents return this long after the last one fell. */
const RESPITE = 14;
const WAVE = ['agent', 'agent', 'riot', 'agent', 'drone', 'agent'];
/** A thrown body that hits harder than this can be heard. */
const LOUD = 9;
/** Every newspaper has its own boxes. */
const PAPERS = ['#8a1f1a', '#1f4a86', '#c9a227', '#2c6a4a', '#d9d6cc', '#c25a1c'];
const LAMPS: readonly Light[] = ['red', 'amber', 'green'];
const SHINE: Record<Light, string> = { red: '#ff2d1f', amber: '#ffa41f', green: '#2dffb0' };

/** Everything that goes on in the street whether or not anyone is fighting in it. The same every day. */
export class CityLife {
  readonly signals = new Signals();
  readonly traffic: Traffic;
  readonly walkers: Walkers;
  readonly railway: Railway;
  private readonly still: EntityView[] = [];
  private readonly heads: { axis: Axis; lamps: [number, number, number][][]; way: Glow['way'] }[];
  private readonly glows: Glow[] = [];
  private readonly stop: (() => void)[] = [];
  private respite = RESPITE;
  private readonly sight: Sight | null;
  /** The people in front of buildings. */
  private readonly seen: Walker[] = [];

  constructor(
    private readonly game: Game,
    private readonly plan: CityPlan,
    private readonly view: CityView,
    readonly crowd: Crowd,
  ) {
    this.sight = plan.blocks ? new Sight(plan.blocks) : null;
    const random = seeded(1837);
    const { grid } = plan;
    const { minX, maxX, minZ, maxZ } = grid.play;
    this.heads = signalPosts(grid).map((post) => ({ axis: post.axis, lamps: signalLamps(post), way: [-Math.sin(post.yaw), 0, -Math.cos(post.yaw)] }));
    this.walkers = new Walkers(this.signals, random, grid);
    this.traffic = new Traffic(game, this.signals, random, grid);
    this.railway = new Railway(game, plan.rails ?? NO_RAILS);
    for (const [type, x, z, yaw] of plan.parked) {
      const color = coat(type, random);
      const at = new Vector3(x, 0, z);
      if (x > minX + EDGE && x < maxX - EDGE && z > minZ + EDGE && z < maxZ - EDGE) {
        game.entities.add(new Vehicle(game.physics, game.views, type, at, yaw, color, false));
        continue;
      }
      const view = game.views.prop(type, { model: type }, at);
      view.mesh.rotation.y = yaw;
      view.paint(Color3.FromHexString(color).toLinearSpace());
      view.lamps = 0.05;
      view.mesh.freezeWorldMatrix();
      this.still.push(view);
    }
    for (const e of game.entities.all) if (e.type === 'newsbox' && e.view instanceof EntityView) e.view.paint(Color3.FromHexString(PAPERS[Math.floor(random() * PAPERS.length)]).toLinearSpace());
    for (const [type, x, z] of plan.guards) game.director.spawn(type, this.floor(x, z));
    const { events } = game;
    const { walkers } = this;
    this.stop.push(
      events.on('throw', ({ entity }) => walkers.scare(entity.position)),
      events.on('blast', ({ point }) => walkers.scare(point, 34)),
      events.on('shot', ({ point }) => walkers.scare(point)),
      events.on('shove', ({ point }) => walkers.scare(point)),
      events.on('strike', ({ point }) => walkers.scare(point, 14)),
      events.on('spill', ({ point }) => walkers.scare(point, 16)),
      events.on('cataclysm', ({ point }) => walkers.scare(point, 40)),
      events.on('singularity', ({ point }) => walkers.scare(point, 34)),
      events.on('grab', ({ entity }) => walkers.scare(entity.position, 11)),
      events.on('impact', ({ thrown, speed, point }) => {
        if (thrown && speed > LOUD) walkers.scare(point);
      }),
    );
    this.show();
  }

  update(dt: number): void {
    this.signals.time += dt;
    const { player, director } = this.game;
    this.walkers.update(dt, player.position);
    const inWay: Obstacle[] = [];
    this.walkers.onRoad(inWay);
    this.traffic.update(dt, inWay);
    this.railway.update(dt);
    this.view.works?.update(dt);
    // Whoever comes is up to the day, where there is one.
    if (this.plan.place) return;
    this.respite = director.aliveCount > 0 ? RESPITE : this.respite - dt;
    if (this.respite > 0) return;
    this.respite = RESPITE;
    WAVE.forEach((type, i) => {
      const [x, z] = this.plan.drops[i % this.plan.drops.length];
      director.dropIn(type, this.floor(x, z));
    });
  }

  /** Leaves out what stands behind a building, seen from the camera; with `all`, nothing. */
  cover(all = false): void {
    const { sight } = this;
    if (!sight) return;
    const { x, z } = this.game.camera.position;
    const hidden = (p: { x: number; z: number }) => !all && sight.blocked(x, z, p.x, p.z);
    for (const e of this.game.entities.all) if (e.kind === 'prop') e.view.covered = !e.held && hidden(e.view.mesh.position);
    for (const view of this.still) view.covered = hidden(view.mesh.position);
    this.seen.length = 0;
    for (const w of this.walkers.all) if (!hidden(w)) this.seen.push(w);
  }

  /** Before each picture. */
  show(): void {
    this.cover();
    const { glows, sight } = this;
    const eye = this.game.camera.position;
    glows.length = 0;
    const lit = { x: this.signals.state('x').light, z: this.signals.state('z').light };
    this.view.signal(lit);
    for (const { axis, lamps, way } of this.heads) {
      if (sight?.blocked(eye.x, eye.z, lamps[0][0][0], lamps[0][0][2])) continue;
      for (const at of lamps[LAMPS.indexOf(lit[axis])]) glows.push({ at, way, color: SHINE[lit[axis]], size: 2.3, strength: 0.75 });
    }
    this.railway.shine(glows);
    this.view.works?.shine(glows);
    for (const { car } of this.traffic.drivers) if (!car.view.covered) car.shine(glows);
    this.view.light(glows);
    this.crowd.update(sight ? this.seen : this.walkers.all, this.game.camera.position);
  }

  dispose(): void {
    for (const stop of this.stop) stop();
    for (const view of this.still) view.dispose();
    this.railway.dispose();
    this.crowd.hide();
  }

  private floor(x: number, z: number): Vector3 {
    return new Vector3(x, 0.15, z);
  }
}

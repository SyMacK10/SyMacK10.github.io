import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { CityLooks } from './CityLooks';
import { seeded } from '../core/random';
import { dressStreets, type Glow } from './dressing';
import { FACADE_NAMES } from './facades';
import { Halos } from './Halos';
import { buildRail } from './rail';
import { layGround } from './ground';
import type { CityPlan } from './plan';
import { signalLamps, signalPosts, type SignalPost } from './posts';
import type { Axis, Light } from './Signals';
import { raiseWalls } from './skyline';
import { Works } from './Works';

/** Most lamps on moving things that are drawn at once. */
const ROOM = 160;

/** Corners of each lamp's disc. */
const SIDES = 12;
const RADIUS = 0.125;
const LENSES: [Light, number[], number[]][] = [
  ['red', [1, 0.2, 0.14], [0.09, 0.015, 0.012]],
  ['amber', [1, 0.66, 0.16], [0.09, 0.05, 0.012]],
  ['green', [0.25, 1, 0.72], [0.012, 0.07, 0.045]],
];

/** All lamps of all signals, in the order of the posts, then red, amber and green, then the two heads. */
function lenses(all: readonly SignalPost[]): VertexData {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const post of all) {
    const [c, s] = [Math.cos(post.yaw), Math.sin(post.yaw)];
    for (const pair of signalLamps(post)) {
      for (const [x, y, z] of pair) {
        const start = positions.length / 3;
        positions.push(x, y, z);
        for (let i = 0; i < SIDES; i++) {
          const a = (i / SIDES) * Math.PI * 2;
          positions.push(x + Math.cos(a) * RADIUS * c, y + Math.sin(a) * RADIUS, z - Math.cos(a) * RADIUS * s);
          indices.push(start, start + 1 + i, start + 1 + ((i + 1) % SIDES));
        }
      }
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  return data;
}

/** What stands still in the city and is only looked at. What it collides with is in the level. */
export class CityView {
  readonly ground: Mesh;
  readonly towers: Mesh[] = [];
  /** Things that throw a shadow on the street. */
  readonly casters: AbstractMesh[] = [];

  readonly boards: Mesh | null = null;
  readonly halos: Halos;
  /** The ways out, where there are any. */
  readonly works: Works | null = null;
  private readonly lenses: Mesh | null = null;
  private readonly signals: SignalPost[];
  private shown = '';

  constructor(
    private readonly scene: Scene,
    plan: CityPlan,
    readonly looks: CityLooks,
  ) {
    const { grid } = plan;
    this.signals = signalPosts(grid);
    looks.follow(grid);
    const own = plan.built?.();
    this.ground = this.mesh('city-ground', own?.ground ?? layGround(grid), looks.ground);
    this.ground.receiveShadows = true;
    for (const name of FACADE_NAMES) {
      const walls = raiseWalls(plan.towers, name);
      if (walls) this.towers.push(this.mesh(`facade-${name}`, walls, looks.facades[name]));
    }
    const { trim, posts, boards, glows } = dressStreets(grid, plan.towers, seeded(1893));
    if (own) {
      trim.add(own.rest);
      glows.push(...own.glows);
    }
    if (trim.triangles > 0) this.towers.push(this.mesh('city-trim', trim.build(), looks.built));
    for (const [name, shape] of [['rail', grid.elevated ? buildRail(grid) : null], ['posts', posts], ['solid', own?.solid]] as const) {
      if (!shape || shape.triangles === 0) continue;
      const mesh = this.mesh(name, shape.build(), looks.built);
      mesh.receiveShadows = true;
      this.casters.push(mesh);
    }
    if (boards.indices?.length) this.boards = this.mesh('boards', boards, looks.boards);
    if (this.signals.length > 0) this.lenses = this.mesh('lenses', lenses(this.signals), looks.lenses);
    if (plan.place) {
      this.works = new Works(scene, plan.place, looks);
      this.casters.push(...this.works.casters);
    }
    this.halos = new Halos(scene, glows, ROOM);
  }

  /** What shows in puddles. */
  get reflected(): AbstractMesh[] {
    return [...this.towers, ...this.casters, ...this.single, ...(this.works?.reflected.filter((m) => !this.works?.casters.includes(m as Mesh)) ?? []), this.halos.mesh];
  }

  private get single(): Mesh[] {
    return [this.boards, this.lenses].filter((m) => m !== null);
  }

  /** Which lamp is lit for traffic along each street. */
  signal(lit: Record<Axis, Light>): void {
    const key = lit.x + lit.z;
    if (key === this.shown || !this.lenses) return;
    this.shown = key;
    const colors = new Float32Array(this.lenses.getTotalVertices() * 4);
    let at = 0;
    for (const { axis } of this.signals) {
      LENSES.forEach(([light, on, off]) => {
        const c = lit[axis] === light ? on : off;
        // Two heads with a disc each.
        for (let i = 0; i < 2 * (SIDES + 1); i++, at += 4) colors.set([...c, 1], at);
      });
    }
    this.lenses.setVerticesData(VertexBuffer.ColorKind, colors, true);
  }

  /** Before every picture: the lamps of whatever moves. */
  light(moving: readonly Glow[]): void {
    this.halos.update(moving, [this.scene.fogStart, this.scene.fogEnd]);
  }

  dispose(): void {
    this.halos.dispose();
    this.works?.dispose();
    for (const m of [this.ground, ...this.single, ...this.towers, ...this.casters]) m.dispose();
  }

  private mesh(name: string, data: VertexData, material: Material): Mesh {
    const mesh = new Mesh(name, this.scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

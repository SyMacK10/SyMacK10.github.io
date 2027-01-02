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
import { SIGNAL_POSTS, signalLamps } from './posts';
import type { Axis, Light } from './Signals';
import { raiseWalls } from './skyline';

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

/** All lamps of all signals, in the order of `SIGNAL_POSTS`, then red, amber and green, then the two heads. */
function lenses(): VertexData {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const post of SIGNAL_POSTS) {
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

  readonly boards: Mesh;
  readonly halos: Halos;
  private readonly lenses: Mesh;
  private shown = '';

  constructor(
    private readonly scene: Scene,
    plan: CityPlan,
    readonly looks: CityLooks,
  ) {
    this.ground = this.mesh('city-ground', layGround(), looks.ground);
    this.ground.receiveShadows = true;
    for (const name of FACADE_NAMES) {
      const walls = raiseWalls(plan.towers, name);
      if (walls) this.towers.push(this.mesh(`facade-${name}`, walls, looks.facades[name]));
    }
    const { trim, posts, boards, glows } = dressStreets(plan.towers, seeded(1893));
    this.towers.push(this.mesh('city-trim', trim.build(), looks.built));
    for (const [name, shape] of [['rail', buildRail()], ['posts', posts]] as const) {
      const mesh = this.mesh(name, shape.build(), looks.built);
      mesh.receiveShadows = true;
      this.casters.push(mesh);
    }
    this.boards = this.mesh('boards', boards, looks.boards);
    this.lenses = this.mesh('lenses', lenses(), looks.lenses);
    this.halos = new Halos(scene, glows, ROOM);
  }

  /** What shows in puddles. */
  get reflected(): AbstractMesh[] {
    return [...this.towers, ...this.casters, this.boards, this.lenses, this.halos.mesh];
  }

  /** Which lamp is lit for traffic along each street. */
  signal(lit: Record<Axis, Light>): void {
    const key = lit.x + lit.z;
    if (key === this.shown) return;
    this.shown = key;
    const colors = new Float32Array(this.lenses.getTotalVertices() * 4);
    let at = 0;
    for (const { axis } of SIGNAL_POSTS) {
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
    for (const m of [this.ground, this.boards, this.lenses, ...this.towers, ...this.casters]) m.dispose();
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

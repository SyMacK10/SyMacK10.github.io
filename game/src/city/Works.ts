import { Constants } from '@babylonjs/core/Engines/constants';
import { Material } from '@babylonjs/core/Materials/material';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { clamp01 } from '../core/math';
import type { CityLooks } from './CityLooks';
import type { Glow } from './dressing';
import { LOOP, STREETS } from './streets';
import { BOARDS, BRIDGE, buildLeaf, buildShutter, buildWays, GANTRY, LETTERING, WAYS, type WayId } from './ways';

const RED = '#ff3b2a';
const [, S2] = LOOP.streets;
const SHEET = { width: 1024, row: 84 };
/** Seconds that each takes to find out that it leads nowhere. */
export const WORKING: Record<WayId, number> = { bridge: 4.4, tunnel: 2.6, checkpoint: 3.4, station: 0.8 };

/** The parts of the four ways out that move, and the fields that close every street. */
export class Works {
  /** Things that throw a shadow on the street. */
  readonly casters: Mesh[];
  readonly glows: Glow[] = [];
  private readonly meshes: Mesh[];
  private readonly leaf: Mesh;
  private readonly shutter: Mesh;
  private readonly veils: StandardMaterial;
  private readonly front: Mesh;
  private readonly letters: StandardMaterial;
  /** Seconds since each was set going. */
  private readonly since = new Map<WayId, number>();
  private time = 0;

  constructor(
    private readonly scene: Scene,
    looks: CityLooks,
  ) {
    const body = (name: string, data: VertexData) => {
      const mesh = this.mesh(name, data);
      mesh.material = looks.built;
      mesh.receiveShadows = true;
      return mesh;
    };
    const still = body('ways', buildWays().build());
    still.freezeWorldMatrix();
    this.leaf = body('bridge-leaf', buildLeaf().build());
    this.leaf.position.set(BRIDGE.pivot, 0.1, S2);
    this.shutter = body('shutter', buildShutter().build());
    this.casters = [still, this.leaf, this.shutter];

    this.veils = new StandardMaterial('veils', scene);
    this.veils.disableLighting = true;
    this.veils.emissiveColor = new Color3(1, 0.24, 0.2);
    this.veils.transparencyMode = Material.MATERIAL_ALPHABLEND;
    this.veils.alphaMode = Constants.ALPHA_ADD;
    this.veils.backFaceCulling = false;
    this.veils.disableDepthWrite = true;
    this.veils.fogEnabled = false;
    const { play, avenues } = LOOP;
    const around = veil([
      ...avenues.flatMap((x) => [play.minZ + 0.8, play.maxZ - 0.8].map((z): [number, number, number, number] => [x - STREETS.avenue, z, x + STREETS.avenue, z])),
      [play.minX + 0.8, -STREETS.street, play.minX + 0.8, STREETS.street],
      [play.maxX - 0.8, -STREETS.street, play.maxX - 0.8, STREETS.street],
    ]);
    this.front = this.mesh('field-front', veil([[GANTRY.x, S2 - STREETS.street, GANTRY.x, S2 + STREETS.street]]));
    const rest = this.mesh('field-walls', around);
    for (const mesh of [this.front, rest]) {
      mesh.material = this.veils;
      mesh.hasVertexAlpha = true;
      mesh.freezeWorldMatrix();
    }

    this.letters = new StandardMaterial('way-letters', scene);
    this.letters.disableLighting = true;
    this.letters.emissiveColor = new Color3(0.8, 0.8, 0.8);
    const boards = this.mesh('way-boards', lettering());
    boards.material = this.letters;
    boards.freezeWorldMatrix();
    this.meshes = [...this.casters, this.front, rest, boards];
    this.update(0);
  }

  /** What shows in puddles. */
  get reflected(): AbstractMesh[] {
    return this.meshes;
  }

  /** Writes the boards. Needs a browser. */
  paint(): void {
    const sheet = new DynamicTexture('way-letters', { width: SHEET.width, height: SHEET.row * (LETTERING.length / 2) }, this.scene, true);
    const g = sheet.getContext() as CanvasRenderingContext2D;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    LETTERING.forEach(({ text, ink, ground }, i) => {
      const [x, y, w] = [(i % 2) * (SHEET.width / 2), Math.floor(i / 2) * SHEET.row, SHEET.width / 2];
      g.fillStyle = ground;
      g.fillRect(x, y, w, SHEET.row);
      g.strokeStyle = ink;
      g.lineWidth = 3;
      g.strokeRect(x + 6, y + 6, w - 12, SHEET.row - 12);
      g.fillStyle = ink;
      let size = 54;
      do g.font = `800 ${size--}px Arial, sans-serif`;
      while (g.measureText(text).width > w - 44);
      g.fillText(text, x + w / 2, y + SHEET.row / 2 + 3);
    });
    sheet.update();
    sheet.anisotropicFilteringLevel = 8;
    this.letters.emissiveTexture = sheet;
    this.letters.emissiveColor = Color3.Black();
    this.letters.onDisposeObservable.addOnce(() => sheet.dispose());
  }

  start(id: WayId): void {
    this.since.set(id, 0);
  }

  update(dt: number): void {
    this.time += dt;
    for (const [id, t] of this.since) this.since.set(id, t + dt);
    const share = (id: WayId) => clamp01((this.since.get(id) ?? 0) / WORKING[id]);
    // Down with a shudder, and no farther than halfway.
    const b = share('bridge');
    const shake = b > 0.9 && b < 1 ? Math.sin(this.time * 60) * 0.006 : 0;
    this.leaf.rotation.z = -(BRIDGE.up - (BRIDGE.up - BRIDGE.jam) * Math.min(1, b / 0.9) ** 1.4 + shake);
    const s = share('tunnel');
    this.shutter.scaling.y = 1 - 0.94 * s;
    this.shutter.position.y = 2.62 * s;
    // The field flickers, goes out, and comes back.
    const t = this.since.get('checkpoint');
    const on = t === undefined ? 1 : t < 0.9 ? (Math.sin(t * 46) > 0 ? 1 : 0.15) : t < WORKING.checkpoint ? 0 : 1;
    this.front.setEnabled(on > 0);
    this.veils.alpha = 0.86 + 0.14 * Math.sin(this.time * 2.1);
  }

  shine(out: Glow[]): void {
    const blink = this.time % 1.1 < 0.6 ? 0.9 : 0.15;
    for (const z of [-3, 0, 3]) out.push({ at: [LOOP.play.minX + 5.6, 1.25, S2 + z], color: RED, size: 2, strength: blink });
    for (const { id, locks } of WAYS) {
      if (this.since.has(id)) continue;
      for (const [x, y, z, yaw] of locks) out.push({ at: [x + Math.sin(yaw) * 0.3, y, z + Math.cos(yaw) * 0.3], color: '#ffb545', size: 3.2, strength: 0.5 });
    }
    if (this.since.has('station')) out.push({ at: [LOOP.play.maxX - 3, 9.2, -4.4], color: RED, size: 5, strength: 1 });
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.veils.dispose();
    this.letters.dispose();
  }

  private mesh(name: string, data: VertexData): Mesh {
    const mesh = new Mesh(name, this.scene);
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    return mesh;
  }
}

/** Upright sheets of light between two points each: bright at the foot, hardly there higher up, with brighter threads in them. */
function veil(walls: [number, number, number, number][]): VertexData {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const strip = (x0: number, z0: number, x1: number, z1: number, levels: [number, number][]) => {
    levels.forEach(([y, alpha], i) => {
      const at = positions.length / 3;
      positions.push(x0, y, z0, x1, y, z1);
      colors.push(1, 1, 1, alpha, 1, 1, 1, alpha);
      if (i > 0) indices.push(at - 2, at - 1, at + 1, at - 2, at + 1, at);
    });
  };
  for (const [x0, z0, x1, z1] of walls) {
    strip(x0, z0, x1, z1, [[0, 0.6], [0.35, 0.26], [3, 0.17], [12, 0.07], [44, 0.03]]);
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [ux, uz] = [(x1 - x0) / length, (z1 - z0) / length];
    for (let d = 0.9; d < length; d += 1.9) strip(x0 + ux * d, z0 + uz * d, x0 + ux * (d + 0.05), z0 + uz * (d + 0.05), [[0, 0.6], [5, 0.24], [16, 0]]);
  }
  const data = new VertexData();
  data.positions = Float32Array.from(positions);
  data.colors = Float32Array.from(colors);
  data.indices = Uint32Array.from(indices);
  return data;
}

function lettering(): VertexData {
  const data = new VertexData();
  const [positions, normals, uvs, indices] = [[], [], [], []] as number[][];
  const rows = LETTERING.length / 2;
  for (const { text, at: [x, y, z], right, width } of BOARDS) {
    const start = positions.length / 3;
    const [u, v] = [(text % 2) / 2, 1 - (Math.floor(text / 2) + 1) / rows];
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      positions.push(x + right[0] * width * a, y + (width / 6.1) * b, z + right[1] * width * a);
      normals.push(right[1], 0, -right[0]);
      uvs.push(u + (a + 0.5) / 2, v + (b + 0.5) / rows);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}


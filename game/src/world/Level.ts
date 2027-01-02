import '@babylonjs/core/Meshes/instancedMesh';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import type { Scene } from '@babylonjs/core/scene';
import { vec3, type OrientedBox } from '../core/math';
import { COLLIDES, Layer } from '../physics/PhysicsWorld';
import type { Pack } from '../assets/Pack';
import { tableSpot } from '../render/finish';
import type { Materials } from '../render/Materials';
import type { CityLooks } from '../city/CityLooks';
import { CityView } from '../city/CityView';
import type { BoxDef, LevelDef, PlacedModel } from './LevelDef';

const WALL = 1;
/** Upright solids narrower than this do not block the camera. */
const THIN = 0.6;
const PAINT_HEIGHT = 0.012;

const COLORS: Record<string, string> = {
  concrete: '#a9adb3',
  paving: '#b9b2a6',
  asphalt: '#4b4f58',
  curb: '#d5d2ca',
  line: '#e9e6da',
  yellow: '#e2b13c',
  agency: '#eceff3',
  red: '#c93430',
  steel: '#7d8792',
  wood: '#a77a4e',
  brick: '#a65f49',
  grass: '#6f9a58',
  water: '#4f9fc4',
  dark: '#3a3e47',
  tile: '#c9d3d2',
  platform: '#8f959c',
  ballast: '#565459',
  gravel: '#a08f7c',
  rail: '#b9c0c8',
  deck: '#6f7683',
  sea: '#27405c',
  soffit: '#5d646d',
};

/** As light, which is what colours on vertices are taken for. */
function color(name: string): Color3 {
  const hex = COLORS[name];
  if (!hex) throw new Error(`Unknown surface "${name}"`);
  return Color3.FromHexString(hex).toLinearSpace();
}

/** One colour all over, and the finish of a surface. */
export function dye(mesh: Mesh, { r, g, b }: Color3, surface: string): void {
  const n = mesh.getTotalVertices();
  const spot = tableSpot(surface);
  mesh.setVerticesData(VertexBuffer.ColorKind, Float32Array.from({ length: n * 4 }, (_, i) => [r, g, b, 1][i % 4]));
  mesh.setVerticesData(VertexBuffer.UV2Kind, Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? 0.5 : spot)));
}

/** Sources for scenery, shared by every level that is loaded. */
export class SceneryModels {
  private readonly sources = new Map<string, Mesh>();

  constructor(
    private readonly scene: Scene,
    private readonly pack: Pack,
    private readonly materials: Materials,
  ) {}

  instance({ model, pos, yaw, pitch = 0, scale }: PlacedModel): AbstractMesh {
    let source = this.sources.get(model);
    if (!source) {
      source = new Mesh(`scenery-${model}`, this.scene);
      this.pack.vertexData(model).applyToMesh(source);
      source.material = this.materials.palette(`scenery-${model}`, model);
      source.isVisible = false;
      source.isPickable = false;
      source.receiveShadows = true;
      this.sources.set(model, source);
    }
    const mesh = source.createInstance(model);
    mesh.isPickable = false;
    mesh.position.copyFrom(vec3(pos));
    mesh.rotation.set(pitch, yaw, 0);
    if (scale) mesh.scaling.copyFrom(vec3(scale));
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

/** Static geometry, built from data. */
export class Level {
  readonly solids: OrientedBox[] = [];
  readonly mesh: Mesh;
  /** Separate, because it must not cast a shadow over everything. */
  readonly roof: Mesh | null = null;
  readonly scenery: AbstractMesh[] = [];
  /** The city's own ground and buildings, where there is a city. */
  readonly city: CityView | null = null;
  private readonly bodies: { body: PhysicsBody; shape: PhysicsShapeBox; node: TransformNode }[] = [];

  constructor(
    private readonly scene: Scene,
    readonly def: LevelDef,
    models: SceneryModels,
    material: PBRMaterial,
    looks: () => CityLooks,
  ) {
    if (def.city) this.city = new CityView(scene, def.city, looks());
    const { minX, maxX, minZ, maxZ } = def.bounds;
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const h = def.wallHeight;
    const top = def.ceiling;
    const visible: Mesh[] = [];
    const add = (center: Vector3, size: Vector3, surface?: string, rotation = Quaternion.Identity(), show = true) => {
      this.addCollider(center, size, rotation);
      this.solids.push({ center, rotation, half: size.scale(0.5) });
      if (show) visible.push(this.addVisual(center, size, rotation, surface));
    };

    const ground = def.floor ?? (def.showWalls ? 'concrete' : 'paving');
    if (!def.bare) add(new Vector3(cx, -0.5, cz), new Vector3(def.deck ? def.deck * 2 : w, 1, d), ground, undefined, !def.city);
    if (def.deck) {
      visible.push(this.addVisual(new Vector3(cx, -34, cz), new Vector3(500, 1, d + 400), Quaternion.Identity(), 'sea'));
    } else if (!def.showWalls && !def.city) {
      // Buildings do not all sit flush with the pavement: carry it on underneath them.
      const apron = new Vector3(cx, -0.55, cz);
      visible.push(this.addVisual(apron, new Vector3(w + 60, 1, d + 60), Quaternion.Identity(), ground));
    }
    for (const side of [-1, 1]) {
      const x = side < 0 ? minX - WALL / 2 : maxX + WALL / 2;
      const z = side < 0 ? minZ - WALL / 2 : maxZ + WALL / 2;
      add(new Vector3(x, h / 2, cz), new Vector3(WALL, h, d + WALL * 2), def.walls, undefined, def.showWalls);
      add(new Vector3(cx, h / 2, z), new Vector3(w, h, WALL), def.walls, undefined, def.showWalls);
      // Unseen continuation of the walls, so thrown bodies cannot leave.
      add(new Vector3(x, (h + top) / 2, cz), new Vector3(WALL, top - h, d + WALL * 2), undefined, undefined, false);
      add(new Vector3(cx, (h + top) / 2, z), new Vector3(w, top - h, WALL), undefined, undefined, false);
    }
    add(new Vector3(cx, top + 0.5, cz), new Vector3(w + 2, 1, d + 2), undefined, undefined, false);

    for (const box of def.boxes) {
      const turn = Quaternion.RotationYawPitchRoll(box.yaw ?? 0, box.pitch ?? 0, 0);
      add(vec3(box.pos), vec3(box.size), box.color, turn, box.color !== '');
    }

    for (const ramp of def.ramps) {
      // A slab as thick as the rise, sunk so only its top face shows and nothing fits underneath.
      const run = Math.abs(ramp.toZ - ramp.fromZ);
      const way = Math.sign(ramp.toZ - ramp.fromZ);
      const angle = Math.atan2(ramp.height, run);
      const thick = ramp.height;
      const center = new Vector3(
        ramp.x,
        (ramp.base ?? 0) + ramp.height / 2 - (thick / 2) * Math.cos(angle),
        (ramp.fromZ + ramp.toZ) / 2 + way * (thick / 2) * Math.sin(angle),
      );
      add(
        center,
        new Vector3(ramp.width, thick, Math.hypot(run, ramp.height)),
        ramp.color,
        Quaternion.RotationYawPitchRoll(0, -angle * way, 0),
        !def.city,
      );
    }

    for (const p of def.paint) {
      visible.push(
        this.addVisual(
          new Vector3(p.pos[0], (p.pos[2] ?? 1) * PAINT_HEIGHT * 0.5, p.pos[1]),
          new Vector3(p.size[0], (p.pos[2] ?? 1) * PAINT_HEIGHT, p.size[1]),
          Quaternion.Identity(),
          p.color,
        ),
      );
    }

    this.mesh = this.city?.ground ?? this.merge('level', visible, material);
    if (def.roof) {
      const slab = this.addVisual(new Vector3(cx, top + 0.5, cz), new Vector3(w + 2, 1, d + 2), Quaternion.Identity(), 'soffit');
      this.roof = this.merge('roof', [slab], material);
    }

    for (const d of def.decor) this.scenery.push(models.instance(d));
  }

  /** In the way until what this returns is called. */
  bar({ pos, size }: BoxDef): () => void {
    this.addCollider(vec3(pos), vec3(size), Quaternion.Identity());
    const bar = this.bodies[this.bodies.length - 1];
    return () => {
      const i = this.bodies.indexOf(bar);
      if (i < 0) return;
      this.bodies.splice(i, 1);
      bar.body.dispose();
      bar.shape.dispose();
      bar.node.dispose();
    };
  }

  dispose(): void {
    for (const { body, shape, node } of this.bodies) {
      body.dispose();
      shape.dispose();
      node.dispose();
    }
    this.city?.dispose();
    this.mesh.dispose();
    this.roof?.dispose();
    for (const m of this.scenery) m.dispose();
  }

  private merge(name: string, parts: Mesh[], material: PBRMaterial): Mesh {
    const mesh = Mesh.MergeMeshes(parts, true, true);
    if (!mesh) throw new Error('Level has no geometry');
    mesh.name = name;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.material = material;
    this.projectUvs(mesh);
    mesh.freezeWorldMatrix();
    return mesh;
  }

  private addCollider(center: Vector3, size: Vector3, rotation: Quaternion): void {
    const node = new TransformNode('solid', this.scene);
    node.position.copyFrom(center);
    node.rotationQuaternion = rotation.clone();
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), size, this.scene);
    shape.material = { friction: 0.7, restitution: 0.1 };
    const layer = Math.max(size.x, size.z) < THIN ? Layer.Post : Layer.World;
    shape.filterMembershipMask = layer;
    shape.filterCollideMask = COLLIDES[layer];
    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = shape;
    this.bodies.push({ body, shape, node });
  }

  private addVisual(center: Vector3, size: Vector3, rotation: Quaternion, surface = 'concrete'): Mesh {
    const mesh = CreateBox('box', { width: size.x, height: size.y, depth: size.z }, this.scene);
    mesh.position.copyFrom(center);
    mesh.rotationQuaternion = rotation.clone();
    dye(mesh, color(surface), surface);
    return mesh;
  }

  /** World-space UVs: one texture tile per metre on every face, whatever the box size. */
  private projectUvs(mesh: Mesh): void {
    const p = mesh.getVerticesData(VertexBuffer.PositionKind);
    const n = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!p || !n) return;
    const uv = new Float32Array((p.length / 3) * 2);
    for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
      const ax = Math.abs(n[i]);
      const ay = Math.abs(n[i + 1]);
      const az = Math.abs(n[i + 2]);
      if (ay >= ax && ay >= az) uv.set([p[i], p[i + 2]], j);
      else if (ax >= az) uv.set([p[i + 2], p[i + 1]], j);
      else uv.set([p[i], p[i + 1]], j);
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv);
  }
}

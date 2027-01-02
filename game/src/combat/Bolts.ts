import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Entity } from '../entities/Entity';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { Element } from './Ground';

const LIFE = 1.6;
const STOPS = Layer.World | Layer.Post | Layer.Prop | Layer.Enemy | Layer.Guard | Layer.Giant;
const COLORS = { fire: new Color3(1, 0.55, 0.16), water: new Color3(0.45, 0.75, 1) };
export type Thrown = keyof typeof COLORS;

interface Bolt {
  kind: Thrown;
  mesh: InstancedMesh;
  velocity: Vector3;
  life: number;
}

/** What the player throws with bare hands: balls of fire, and water. */
export class Bolts {
  /** `way`: where it was going. */
  onHit: (kind: Element, point: Vector3, way: Vector3, entity: Entity | undefined) => void = () => undefined;
  readonly live: Bolt[] = [];
  private readonly pool: Record<Thrown, InstancedMesh[]> = { fire: [], water: [] };
  private readonly sources: Record<Thrown, Mesh>;
  private readonly next = new Vector3();

  constructor(
    scene: Scene,
    private readonly physics: PhysicsWorld,
  ) {
    const source = (kind: Thrown, diameter: number) => {
      const mesh = CreateSphere(`bolt-${kind}`, { diameter, segments: 6 }, scene);
      const material = new StandardMaterial(`bolt-${kind}`, scene);
      material.disableLighting = true;
      material.emissiveColor = COLORS[kind];
      mesh.material = material;
      mesh.isVisible = false;
      return mesh;
    };
    this.sources = { fire: source('fire', 0.3), water: source('water', 0.24) };
  }

  throw(kind: Thrown, from: Vector3, velocity: Vector3): void {
    const mesh = this.pool[kind].pop() ?? this.sources[kind].createInstance('bolt');
    mesh.isPickable = false;
    mesh.setEnabled(true);
    mesh.position.copyFrom(from);
    this.live.push({ kind, mesh, velocity: velocity.clone(), life: LIFE });
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const { kind, mesh, velocity } = this.live[i];
      if (kind === 'water') velocity.y -= 9 * dt;
      velocity.scaleToRef(dt, this.next).addInPlace(mesh.position);
      const hit = this.physics.raycast(mesh.position, this.next, STOPS);
      this.live[i].life -= dt;
      mesh.position.copyFrom(hit?.point ?? this.next);
      if (!hit && this.live[i].life > 0) continue;
      this.recycle(i);
      if (hit) this.onHit(kind, hit.point, velocity, hit.body ? this.physics.owners.get(hit.body) : undefined);
    }
  }

  /** Undo the last ones, as if they had never been. */
  takeBack(count: number): void {
    for (let i = 0; i < count && this.live.length > 0; i++) this.recycle(this.live.length - 1);
  }

  clear(): void {
    this.takeBack(this.live.length);
  }

  private recycle(i: number): void {
    const [{ kind, mesh }] = this.live.splice(i, 1);
    mesh.setEnabled(false);
    this.pool[kind].push(mesh);
  }
}

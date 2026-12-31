import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import type { Scene } from '@babylonjs/core/scene';
import type { OrientedBox } from '../core/math';
import type { Entity } from '../entities/Entity';
import { COLLIDES, Layer } from '../physics/PhysicsWorld';
import { DOOR } from './District';

const SLIDE_SPEED = 5;
const STRIPES = 5;

/** A door held shut by locks. Break them all and it sinks into the ground. */
export class Gate {
  readonly locks: Entity[] = [];
  readonly mesh: Mesh;
  readonly box: OrientedBox;
  open = false;
  private readonly body: PhysicsBody;
  private readonly shape: PhysicsShapeBox;
  private readonly up: Vector3;
  private readonly down: Vector3;

  constructor(
    scene: Scene,
    readonly z: number,
    material: Material,
  ) {
    this.up = new Vector3(0, DOOR.height / 2, z);
    this.down = new Vector3(0, -DOOR.height / 2 - 0.05, z);
    const size = new Vector3(DOOR.width, DOOR.height, DOOR.thickness);
    this.mesh = CreateBox('gate', { width: size.x, height: size.y, depth: size.z }, scene);
    this.mesh.position.copyFrom(this.up);
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    this.mesh.material = material;
    const colors = new Float32Array(this.mesh.getTotalVertices() * 4);
    for (let i = 0; i < colors.length; i += 4) colors.set([0.79, 0.2, 0.19, 1], i);
    this.mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    for (let i = 0; i < STRIPES; i++) {
      const bar = CreateBox('gate-bar', { width: DOOR.width, height: 0.22, depth: DOOR.thickness + 0.1 }, scene);
      bar.parent = this.mesh;
      bar.position.y = ((i + 0.5) / STRIPES - 0.5) * DOOR.height;
      bar.isPickable = false;
      bar.material = material;
      const white = new Float32Array(bar.getTotalVertices() * 4).fill(0.93);
      bar.setVerticesData(VertexBuffer.ColorKind, white);
    }

    this.shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), size, scene);
    this.shape.filterMembershipMask = Layer.World;
    this.shape.filterCollideMask = COLLIDES[Layer.World];
    this.body = new PhysicsBody(this.mesh, PhysicsMotionType.ANIMATED, false, scene);
    this.body.shape = this.shape;
    this.box = { center: this.up, rotation: Quaternion.Identity(), half: size.scale(0.5) };
  }

  get locksLeft(): number {
    return this.locks.filter((l) => l.alive).length;
  }

  update(dt: number): void {
    const target = this.open ? this.down : this.up;
    const y = this.mesh.position.y;
    const gap = target.y - y;
    if (Math.abs(gap) < 1e-3) return;
    const step = Math.sign(gap) * Math.min(Math.abs(gap), SLIDE_SPEED * dt);
    this.body.setTargetTransform(new Vector3(0, y + step, this.z), Quaternion.Identity());
  }

  dispose(): void {
    this.body.dispose();
    this.shape.dispose();
    this.mesh.dispose();
  }
}

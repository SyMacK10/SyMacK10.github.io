import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import type { Scene } from '@babylonjs/core/scene';
import type { PlazaDef } from '../data';
import { vec3, type OrientedBox } from '../core/math';
import { COLLIDES, Layer } from '../physics/PhysicsWorld';

const WALL = 1;

/** Static grey-box geometry, built from data. */
export class Plaza {
  readonly solids: OrientedBox[] = [];
  readonly mesh: Mesh;
  readonly material: StandardMaterial;

  constructor(
    private readonly scene: Scene,
    def: PlazaDef,
  ) {
    const s = def.halfSize;
    const h = def.wallHeight;
    const top = def.ceiling;
    const visible: Mesh[] = [];
    const add = (center: Vector3, size: Vector3, rotation = Quaternion.Identity(), show = true) => {
      this.addCollider(center, size, rotation);
      this.solids.push({ center, rotation, half: size.scale(0.5) });
      if (show) visible.push(this.addVisual(center, size, rotation));
    };

    add(new Vector3(0, -0.5, 0), new Vector3(s * 2, 1, s * 2));
    for (const side of [-1, 1]) {
      const at = side * (s + WALL / 2);
      add(new Vector3(at, h / 2, 0), new Vector3(WALL, h, s * 2 + WALL * 2));
      add(new Vector3(0, h / 2, at), new Vector3(s * 2, h, WALL));
      // Unseen continuation of the walls, so thrown bodies cannot leave the plaza.
      add(new Vector3(at, (h + top) / 2, 0), new Vector3(WALL, top - h, s * 2 + WALL * 2), undefined, false);
      add(new Vector3(0, (h + top) / 2, at), new Vector3(s * 2, top - h, WALL), undefined, false);
    }
    add(new Vector3(0, top + 0.5, 0), new Vector3(s * 2 + 2, 1, s * 2 + 2), undefined, false);

    for (const box of def.boxes) add(vec3(box.pos), vec3(box.size));

    for (const ramp of def.ramps) {
      // A slab as thick as the rise, sunk so only its top face shows and nothing fits underneath.
      const run = ramp.toZ - ramp.fromZ;
      const angle = Math.atan2(ramp.height, run);
      const thick = ramp.height;
      const center = new Vector3(
        ramp.x,
        ramp.height / 2 - (thick / 2) * Math.cos(angle),
        (ramp.fromZ + ramp.toZ) / 2 + (thick / 2) * Math.sin(angle),
      );
      add(
        center,
        new Vector3(ramp.width, thick, Math.hypot(run, ramp.height)),
        Quaternion.RotationYawPitchRoll(0, -angle, 0),
      );
    }

    const merged = Mesh.MergeMeshes(visible, true, true);
    if (!merged) throw new Error('Plaza has no geometry');
    this.mesh = merged;
    this.mesh.name = 'plaza';
    this.mesh.isPickable = false;
    this.material = new StandardMaterial('plaza-mat', scene);
    this.material.specularColor = Color3.Black();
    this.material.diffuseColor = new Color3(0.62, 0.63, 0.65);
    this.mesh.material = this.material;
    this.projectUvs();
    this.mesh.freezeWorldMatrix();
  }

  private addCollider(center: Vector3, size: Vector3, rotation: Quaternion): void {
    const node = new TransformNode('solid', this.scene);
    node.position.copyFrom(center);
    node.rotationQuaternion = rotation.clone();
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), size, this.scene);
    shape.material = { friction: 0.7, restitution: 0.1 };
    shape.filterMembershipMask = Layer.World;
    shape.filterCollideMask = COLLIDES[Layer.World];
    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = shape;
  }

  private addVisual(center: Vector3, size: Vector3, rotation: Quaternion): Mesh {
    const mesh = CreateBox('box', { width: size.x, height: size.y, depth: size.z }, this.scene);
    mesh.position.copyFrom(center);
    mesh.rotationQuaternion = rotation.clone();
    return mesh;
  }

  /** World-space UVs: one texture tile per metre on every face, whatever the box size. */
  private projectUvs(): void {
    const p = this.mesh.getVerticesData(VertexBuffer.PositionKind);
    const n = this.mesh.getVerticesData(VertexBuffer.NormalKind);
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
    this.mesh.setVerticesData(VertexBuffer.UVKind, uv);
  }
}

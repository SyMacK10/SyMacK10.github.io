import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { clamp } from '../core/math';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { Entity } from './Entity';
import type { EntityWorld } from './EntityWorld';
import type { Player } from './Player';

const RADIUS = 0.12;
const LIFE = 4;

interface Shot {
  mesh: InstancedMesh;
  velocity: Vector3;
  damage: number;
  life: number;
}

/** Enemy shots. Stopped by walls and props, so a held body works as a shield. */
export class Projectiles {
  private readonly live: Shot[] = [];
  private readonly pool: InstancedMesh[] = [];
  private readonly source: Mesh;
  private readonly next = new Vector3();

  constructor(
    scene: Scene,
    private readonly physics: PhysicsWorld,
    private readonly entities: EntityWorld,
    private readonly onEntityHit: (entity: Entity, damage: number) => void,
  ) {
    this.source = CreateSphere('shot', { diameter: RADIUS * 2, segments: 6 }, scene);
    const material = new StandardMaterial('shot-mat', scene);
    material.disableLighting = true;
    material.emissiveColor = new Color3(1, 0.35, 0.2);
    this.source.material = material;
    this.source.isVisible = false;
  }

  get count(): number {
    return this.live.length;
  }

  fire(from: Vector3, velocity: Vector3, damage: number): void {
    const mesh = this.pool.pop() ?? this.source.createInstance('shot');
    mesh.isPickable = false;
    mesh.setEnabled(true);
    mesh.position.copyFrom(from);
    this.live.push({ mesh, velocity: velocity.clone(), damage, life: LIFE });
  }

  update(dt: number, player: Player): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const shot = this.live[i];
      const from = shot.mesh.position;
      shot.velocity.scaleToRef(dt, this.next).addInPlace(from);
      const hit = this.physics.raycast(from, this.next, Layer.World | Layer.Prop | Layer.Held);
      const end = hit ? hit.point : this.next;
      shot.life -= dt;
      if (this.touchesPlayer(end, player)) {
        player.damage(shot.damage);
        // A dodge lets the shot pass through rather than soaking it up.
        if (!player.dodging) shot.life = 0;
      } else if (hit) {
        const entity = this.entities.fromBody(hit.body);
        if (entity) this.onEntityHit(entity, shot.damage);
        shot.life = 0;
      }
      from.copyFrom(end);
      if (shot.life <= 0 || hit) this.recycle(i);
    }
  }

  clear(): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.recycle(i);
  }

  private touchesPlayer(p: Vector3, player: Player): boolean {
    const c = player.position;
    const reach = player.halfHeight - player.radius;
    const y = clamp(p.y, c.y - reach, c.y + reach);
    return Math.hypot(p.x - c.x, p.y - y, p.z - c.z) < player.radius + RADIUS;
  }

  private recycle(i: number): void {
    const [shot] = this.live.splice(i, 1);
    shot.mesh.setEnabled(false);
    this.pool.push(shot.mesh);
  }
}

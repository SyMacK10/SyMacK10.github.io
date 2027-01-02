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
import type { Player } from './Player';

const RADIUS = 0.12;
const LIFE = 4;
const RETURN_DAMAGE = 6;
/** Shots pass through their own side. */
const FIRED = Layer.World | Layer.Post | Layer.Prop | Layer.Held;
const RETURNED = FIRED | Layer.Enemy | Layer.Guard;

interface Shot {
  mesh: InstancedMesh;
  velocity: Vector3;
  damage: number;
  life: number;
  owner: Entity | undefined;
  /** Sent back by the player: now it is their shot. */
  returned: boolean;
}

/** Enemy shots. Stopped by walls and props, so a held body works as a shield. */
export class Projectiles {
  /** Shots dodged through go back where they came from. */
  reflect = false;
  onFire: ((from: Vector3) => void) | undefined;
  /** How fast time runs at a point. */
  paceAt: (p: Vector3) => number = () => 1;
  /** A shot went through the player in the middle of a dodge. */
  onDodged: (() => void) | undefined;
  private readonly live: Shot[] = [];
  private readonly pool: InstancedMesh[] = [];
  private readonly source: Mesh;
  private readonly next = new Vector3();

  constructor(
    scene: Scene,
    private readonly physics: PhysicsWorld,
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

  fire(from: Vector3, velocity: Vector3, damage: number, owner?: Entity): void {
    const mesh = this.pool.pop() ?? this.source.createInstance('shot');
    mesh.isPickable = false;
    mesh.setEnabled(true);
    mesh.position.copyFrom(from);
    this.live.push({ mesh, velocity: velocity.clone(), damage, life: LIFE, owner, returned: false });
    this.onFire?.(from);
  }

  update(step: number, player: Player): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const shot = this.live[i];
      const from = shot.mesh.position;
      const dt = step * this.paceAt(from);
      shot.velocity.scaleToRef(dt, this.next).addInPlace(from);
      const hit = this.physics.raycast(from, this.next, shot.returned ? RETURNED : FIRED);
      const end = hit ? hit.point : this.next;
      shot.life -= dt;
      if (!shot.returned && this.touchesPlayer(end, player)) {
        if (player.dodging && this.reflect) {
          this.sendBack(shot);
          this.onDodged?.();
          continue;
        }
        if (player.dodging) this.onDodged?.();
        player.hurt(shot.damage);
        // A dodge lets the shot pass through rather than soaking it up.
        if (!player.dodging) shot.life = 0;
      } else if (hit) {
        const entity = hit.body && this.physics.owners.get(hit.body);
        if (entity) this.onEntityHit(entity, shot.damage);
        shot.life = 0;
      }
      from.copyFrom(end);
      if (shot.life <= 0 || hit) this.recycle(i);
    }
  }

  /** Stop every shot near a point, or send it back, and say how many there were. */
  absorb(center: Vector3, radius: number, back = false): number {
    let n = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const { mesh, returned } = this.live[i];
      if (returned || Vector3.DistanceSquared(mesh.position, center) > radius * radius) continue;
      if (back) this.sendBack(this.live[i]);
      else this.recycle(i);
      n++;
    }
    return n;
  }

  /** Undo the last one, as if it had never been. */
  takeBack(): void {
    if (this.live.length > 0) this.recycle(this.live.length - 1);
  }

  clear(): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.recycle(i);
  }

  private sendBack(shot: Shot): void {
    const speed = shot.velocity.length() * 1.6;
    const target = shot.owner && !shot.owner.disposed ? shot.owner.center : null;
    if (target) target.subtractToRef(shot.mesh.position, shot.velocity).normalize().scaleInPlace(speed);
    else shot.velocity.scaleInPlace(-1.6);
    shot.returned = true;
    shot.damage *= RETURN_DAMAGE;
    shot.life = LIFE;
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

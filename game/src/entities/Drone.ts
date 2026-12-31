import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp } from '../core/math';
import { Layer } from '../physics/PhysicsWorld';
import { Enemy, type EnemyContext } from './Enemy';

/** Circles overhead and shoots. One hit brings it down, and it goes off like a grenade. */
export class Drone extends Enemy {
  private cooldown = 1 + Math.random();
  private orbit = Math.random() < 0.5 ? -1 : 1;
  private readonly bob = Math.random() * 6;
  private time = 0;

  protected override fight(dt: number, ctx: EnemyContext): void {
    const { def, position, wish } = this;
    const { shotCooldown = 2, shotWindup = 0.4, shootRange = 20, hover = 3 } = def;
    this.time += dt;
    this.body.setGravityFactor(0);
    const player = ctx.player.position;
    const range = this.rangeTo(ctx.player);

    const outX = (position.x - player.x) / (range || 1);
    const outZ = (position.z - player.z) / (range || 1);
    if (this.seesPlayer) {
      const pull = clamp((def.preferredRange - range) / 3, -1, 1);
      wish.set(outX * pull + outZ * 0.6 * this.orbit, 0, outZ * pull - outX * 0.6 * this.orbit);
    } else if (!ctx.flow.direction(position, wish)) wish.setAll(0);
    if (this.windup > 0) wish.scaleInPlace(0.2);

    const v = this.velocity(this.v);
    const speed = wish.length() > 1 ? def.moveSpeed / wish.length() : def.moveSpeed;
    const step = def.acceleration * dt;
    v.x += clamp(wish.x * speed - v.x, -step, step);
    v.z += clamp(wish.z * speed - v.z, -step, step);
    // Something in the way: turn round and climb.
    const ahead = position.add(new Vector3(v.x, 0, v.z).scaleInPlace(0.45));
    const blocked = v.lengthSquared() > 1 && this.physics.raycast(position, ahead, Layer.World | Layer.Post);
    if (blocked && Math.random() < dt * 4) this.orbit = -this.orbit;
    const floor = ctx.flow.floorAt(position) ?? 0;
    const height = Math.max(floor, player.y - 1) + hover + Math.sin(this.time * 2 + this.bob) * 0.25 + (blocked ? 3 : 0);
    v.y += clamp(clamp((height - position.y) * 3, -5, 5) - v.y, -step * 2, step * 2);
    this.body.setLinearVelocity(v);
    this.turn(this.faceYaw);

    if (this.windup > 0) {
      this.windup -= dt;
      if (this.windup <= 0) {
        this.cooldown = shotCooldown * (0.75 + Math.random() * 0.5);
        this.fire(ctx);
      }
      return;
    }
    this.cooldown -= dt;
    if (this.cooldown <= 0 && this.seesPlayer && range < shootRange && ctx.requestShot()) this.windup = shotWindup;
  }

  protected override onDown(): void {
    super.onDown();
    if (!this.held) this.body.setGravityFactor(1);
  }

  protected override onStand(): void {
    this.view.mesh.rotationQuaternion?.copyFrom(Quaternion.RotationYawPitchRoll(this.yaw(), 0, 0));
  }
}

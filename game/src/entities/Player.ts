import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CharacterSupportedState, PhysicsCharacterController } from '@babylonjs/core/Physics/v2/characterController';
import type { Scene } from '@babylonjs/core/scene';
import type { PlayerDef } from '../data';
import type { InputManager } from '../input/InputManager';
import { COLLIDES, Layer, type PhysicsWorld } from '../physics/PhysicsWorld';

const DOWN = new Vector3(0, -1, 0);
/** Running over the top of a ramp keeps contact if the floor is within this drop. */
const SNAP_DROP = 0.45;

/** Kinematic capsule: precise control, but it still shoves dynamic bodies. */
export class Player {
  readonly mesh: Mesh;
  readonly velocity = Vector3.Zero();
  health: number;
  grounded = false;
  yaw = 0;

  private readonly controller: PhysicsCharacterController;
  private readonly material: StandardMaterial;
  private readonly gravity: Vector3;
  private readonly start: Vector3;
  private readonly dodgeDirection = Vector3.Zero();
  private coyote = 0;
  private jumpBuffer = 0;
  private canSnap = false;
  private dodgeTimer = 0;
  private dodgeCooldown = 0;

  constructor(
    scene: Scene,
    private readonly physics: PhysicsWorld,
    private readonly def: PlayerDef,
    start: Vector3,
  ) {
    this.start = start.clone();
    this.health = def.health;
    this.gravity = new Vector3(0, -def.gravity, 0);
    this.controller = new PhysicsCharacterController(
      start,
      { capsuleHeight: def.height, capsuleRadius: def.radius },
      scene,
    );
    this.controller.shape.filterMembershipMask = Layer.Player;
    this.controller.shape.filterCollideMask = COLLIDES[Layer.Player];
    this.controller.characterMass = def.mass;
    this.controller.characterStrength = def.pushStrength;
    this.controller.maxCharacterSpeedForSolver = 60;
    this.controller.maxSlopeCosine = Math.cos((50 * Math.PI) / 180);

    this.mesh = CreateCapsule('player', { radius: def.radius, height: def.height, tessellation: 20 }, scene);
    this.mesh.isPickable = false;
    this.mesh.rotationQuaternion = Quaternion.Identity();
    this.material = new StandardMaterial('player-mat', scene);
    this.material.diffuseColor = new Color3(0.88, 0.9, 0.95);
    this.material.specularColor = Color3.Black();
    this.mesh.material = this.material;
    const visor = CreateBox('visor', { width: 0.42, height: 0.16, depth: 0.2 }, scene);
    visor.parent = this.mesh;
    visor.position.set(0, 0.55, 0.28);
    visor.isPickable = false;
    const visorMaterial = new StandardMaterial('visor-mat', scene);
    visorMaterial.diffuseColor = new Color3(0.15, 0.3, 0.55);
    visorMaterial.specularColor = Color3.Black();
    visor.material = visorMaterial;
    this.syncMesh();
  }

  /** Capsule centre. */
  get position(): Vector3 {
    return this.controller.getPosition();
  }

  get alive(): boolean {
    return this.health > 0;
  }

  get maxHealth(): number {
    return this.def.health;
  }

  get radius(): number {
    return this.def.radius;
  }

  get halfHeight(): number {
    return this.def.height / 2;
  }

  get dodging(): boolean {
    return this.dodgeTimer > 0;
  }

  /** Dodging avoids damage. */
  damage(amount: number): void {
    if (this.dodging) return;
    this.health = Math.max(0, this.health - amount);
  }

  reset(): void {
    this.health = this.def.health;
    this.velocity.setAll(0);
    this.controller.setVelocity(this.velocity);
    this.controller.setPosition(this.start);
    this.coyote = this.jumpBuffer = this.dodgeTimer = this.dodgeCooldown = 0;
    this.syncMesh();
  }

  teleport(position: Vector3): void {
    this.controller.setPosition(position);
    this.velocity.setAll(0);
    this.controller.setVelocity(this.velocity);
    this.syncMesh();
  }

  update(dt: number, input: InputManager, yaw: number): void {
    const def = this.def;
    this.yaw = yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const wishX = input.move.x * cos + input.move.y * sin;
    const wishZ = -input.move.x * sin + input.move.y * cos;

    const support = this.controller.checkSupport(dt, DOWN);
    const rising = this.velocity.y > 0.5 && this.coyote <= 0;
    this.grounded = support.supportedState === CharacterSupportedState.SUPPORTED && !rising;

    this.coyote = this.grounded ? def.coyoteTime : this.coyote - dt;
    this.jumpBuffer = input.pressed('jump') ? def.jumpBuffer : this.jumpBuffer - dt;
    this.dodgeCooldown -= dt;

    const v = this.velocity.copyFrom(this.controller.getVelocity());
    const ground = support.averageSurfaceVelocity;
    if (this.grounded) v.subtractInPlace(ground);

    if (input.pressed('dodge') && this.dodgeCooldown <= 0) {
      this.dodgeTimer = def.dodgeTime;
      this.dodgeCooldown = def.dodgeCooldown;
      const length = Math.hypot(wishX, wishZ);
      // With no direction held, hop back out of trouble.
      if (length > 0.1) this.dodgeDirection.set(wishX / length, 0, wishZ / length);
      else this.dodgeDirection.set(-sin, 0, -cos);
    }

    if (this.dodgeTimer > 0) {
      this.dodgeTimer -= dt;
      const speed = this.dodgeTimer > 0 ? def.dodgeSpeed : def.runSpeed;
      v.x = this.dodgeDirection.x * speed;
      v.z = this.dodgeDirection.z * speed;
    } else {
      const dx = wishX * def.runSpeed - v.x;
      const dz = wishZ * def.runSpeed - v.z;
      const gap = Math.hypot(dx, dz);
      const step = (this.grounded ? def.groundAcceleration : def.airAcceleration) * dt;
      const k = gap > step ? step / gap : 1;
      v.x += dx * k;
      v.z += dz * k;
    }

    if (this.grounded) {
      // Follow the slope, so running downhill does not turn into a series of hops.
      const n = support.averageSurfaceNormal;
      v.y = n.y > 0.1 ? -(v.x * n.x + v.z * n.z) / n.y : 0;
      v.addInPlace(ground);
      this.canSnap = true;
    } else {
      v.y -= def.gravity * dt;
      const drop = this.canSnap ? this.dropToFloor() : null;
      if (drop === null) this.canSnap = false;
      else {
        this.grounded = true;
        this.coyote = def.coyoteTime;
        v.y = -Math.min(drop / dt, def.runSpeed);
      }
    }

    if (this.jumpBuffer > 0 && this.coyote > 0) {
      v.y = def.jumpSpeed;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.grounded = false;
      this.canSnap = false;
    }

    this.controller.setVelocity(v);
    this.controller.integrate(dt, support, this.gravity);
    this.velocity.copyFrom(this.controller.getVelocity());
    if (this.position.y < -8) this.teleport(this.start);
    this.syncMesh();
  }

  setAlpha(alpha: number): void {
    this.material.alpha = alpha;
    this.mesh.setEnabled(alpha > 0.02);
  }

  /** Gap under the feet if there is walkable floor just below, else null. */
  private dropToFloor(): number | null {
    const from = this.position;
    const foot = this.halfHeight;
    const to = from.add(new Vector3(0, -(foot + SNAP_DROP), 0));
    const hit = this.physics.raycast(from, to, Layer.World);
    return hit && hit.normal.y > this.controller.maxSlopeCosine ? Math.max(0, hit.distance - foot) : null;
  }

  private syncMesh(): void {
    this.mesh.position.copyFrom(this.position);
    if (this.mesh.rotationQuaternion) Quaternion.RotationYawPitchRollToRef(this.yaw, 0, 0, this.mesh.rotationQuaternion);
  }
}

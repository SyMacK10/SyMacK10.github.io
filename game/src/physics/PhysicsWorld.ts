import '@babylonjs/core/Physics/joinedPhysicsEngineComponent';
import '@babylonjs/core/Physics/v2/physicsEngineComponent';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsRaycastResult } from '@babylonjs/core/Physics/physicsRaycastResult';
import { ShapeCastResult } from '@babylonjs/core/Physics/shapeCastResult';
import type { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import type { PhysicsEngine } from '@babylonjs/core/Physics/v2/physicsEngine';
import { PhysicsShapeSphere } from '@babylonjs/core/Physics/v2/physicsShape';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin';
import type { Entity } from '../entities/Entity';
import type { Scene } from '@babylonjs/core/scene';

export const Layer = {
  World: 1,
  Player: 2,
  Enemy: 4,
  Prop: 8,
  /** Held, or thrown a moment ago: collides with everything except the player. */
  Held: 16,
  /** A shield on someone's arm. Passes through its own side. */
  Guard: 32,
  /** In flight after a throw, past the player: the state in which bodies hit guards. */
  Thrown: 64,
  /** Ragdoll arms, legs and heads. */
  Limb: 128,
  /** Lamp posts and the like: solid, but too thin to block the camera, a view or a grab. */
  Post: 256,
  /** The Warden. Shoves the player aside in code: a solver would press them through the floor. */
  Giant: 512,
} as const;

/** What each layer collides with. */
export const COLLIDES: Record<number, number> = {
  [Layer.World]: ~0,
  [Layer.Player]: Layer.World | Layer.Post | Layer.Enemy | Layer.Prop | Layer.Guard | Layer.Thrown,
  [Layer.Enemy]: ~0,
  [Layer.Prop]: ~0,
  [Layer.Held]: ~Layer.Player,
  [Layer.Guard]: Layer.Player | Layer.Prop | Layer.Held | Layer.Thrown,
  [Layer.Thrown]: ~0,
  [Layer.Limb]: Layer.World | Layer.Post | Layer.Prop,
  [Layer.Post]: ~0,
  [Layer.Giant]: ~Layer.Player,
};

export const GRAVITY = 16;

export interface RayHit {
  point: Vector3;
  normal: Vector3;
  distance: number;
  body: PhysicsBody | undefined;
}

/** Owns the Havok world. Stepped by the game loop, not by Babylon, so pause and hit-stop are exact. */
export class PhysicsWorld {
  /** Which entity each body belongs to. A ragdoll's limbs all lead to the same one. */
  readonly owners = new Map<PhysicsBody, Entity>();
  readonly plugin: HavokPlugin;
  private readonly engine: PhysicsEngine;
  private readonly castShapes = new Map<number, PhysicsShapeSphere>();
  private readonly rayResult = new PhysicsRaycastResult();
  private readonly castIn = new ShapeCastResult();
  private readonly castOut = new ShapeCastResult();

  constructor(
    private readonly scene: Scene,
    havok: unknown,
  ) {
    this.plugin = new HavokPlugin(true, havok);
    scene.enablePhysics(new Vector3(0, -GRAVITY, 0), this.plugin);
    scene.physicsEnabled = false;
    this.engine = scene.getPhysicsEngine() as PhysicsEngine;
  }

  step(dt: number): void {
    this.engine._step(dt);
  }

  raycast(from: Vector3, to: Vector3, mask: number, ignore?: PhysicsBody): RayHit | null {
    const r = this.rayResult;
    this.plugin.raycast(from, to, r, { membership: ~0, collideWith: mask, ignoreBody: ignore });
    if (!r.hasHit) return null;
    return {
      point: r.hitPointWorld.clone(),
      normal: r.hitNormalWorld.clone(),
      distance: Vector3.Distance(from, r.hitPointWorld),
      body: r.body,
    };
  }

  /** Fraction of the path a sphere can travel before touching anything on `mask`; 1 if clear. */
  sphereCast(from: Vector3, to: Vector3, radius: number, mask: number): number {
    const key = radius * 1000 + mask * 1e6;
    let shape = this.castShapes.get(key);
    if (!shape) {
      shape = new PhysicsShapeSphere(Vector3.Zero(), radius, this.scene);
      shape.filterMembershipMask = ~0;
      shape.filterCollideMask = mask;
      this.castShapes.set(key, shape);
    }
    this.plugin.shapeCast(
      {
        shape,
        rotation: Quaternion.Identity(),
        startPosition: from,
        endPosition: to,
        shouldHitTriggers: false,
      },
      this.castIn,
      this.castOut,
    );
    return this.castIn.hasHit ? this.castIn.hitFraction : 1;
  }
}

import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsConstraintAxis, PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { Physics6DoFConstraint } from '@babylonjs/core/Physics/v2/physicsConstraint';
import { PhysicsShapeCapsule, type PhysicsShape } from '@babylonjs/core/Physics/v2/physicsShape';
import type { Scene } from '@babylonjs/core/scene';
import type { Pose, Rig } from '../anim/Rig';
import { COLLIDES, Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import { rescale, type Entity } from './Entity';

interface PartDef {
  bone: string;
  /** Part it hangs from; the torso if left out. */
  on?: string;
  mass: number;
  /** Radians either way from the resting pose: twist along the limb, then swing. */
  twist: number;
  swing: number;
}

const PARTS: PartDef[] = [
  { bone: 'head', mass: 4, twist: 0.5, swing: 0.5 },
  ...['l', 'r'].flatMap((s): PartDef[] => [
    { bone: `upperarm.${s}`, mass: 2, twist: 0.5, swing: 1.5 },
    { bone: `lowerarm.${s}`, on: `upperarm.${s}`, mass: 2, twist: 0.3, swing: 1.1 },
    { bone: `upperleg.${s}`, mass: 3, twist: 0.3, swing: 1.1 },
    { bone: `lowerleg.${s}`, on: `upperleg.${s}`, mass: 3, twist: 0.2, swing: 0.9 },
  ]),
];

interface Part {
  def: PartDef;
  bone: number;
  node: TransformNode;
  body: PhysicsBody;
  shape: PhysicsShape;
  joint: Physics6DoFConstraint;
}

interface Rest {
  position: Vector3;
  rotation: Quaternion;
}

const restPoses = new WeakMap<Rig, { pose: Pose; bones: Rest[] }>();

/** The stance limbs start from and swing around: the first frame of the idle clip. */
function restOf(rig: Rig): { pose: Pose; bones: Rest[] } {
  let rest = restPoses.get(rig);
  if (!rest) {
    const pose = rig.createPose();
    rig.sample(rig.pack.clip('idle'), 0, false, pose);
    restPoses.set(rig, (rest = { pose, bones: rig.solve(pose) }));
  }
  return rest;
}

/** Limbs and a head, jointed to an entity whose own body plays the torso. */
export class Ragdoll {
  private readonly parts: Part[] = [];
  private readonly rest: { pose: Pose; bones: Rest[] };

  constructor(
    private readonly scene: Scene,
    private readonly physics: PhysicsWorld,
    private readonly rig: Rig,
    private readonly owner: Entity,
    private readonly scale: number,
    /** From the torso's origin down to the soles. */
    private readonly feet: number,
  ) {
    this.rest = restOf(rig);
    const velocity = owner.velocity(new Vector3());
    for (const def of PARTS) this.parts.push(this.build(def, velocity));
  }

  /** Drag both hands towards a point. */
  reach(point: Vector3): void {
    for (const { def, node, body } of this.parts) {
      if (!def.bone.startsWith('lowerarm')) continue;
      const pull = point.subtract(node.position).scaleInPlace(14);
      const speed = pull.length();
      body.setLinearVelocity(speed > 12 ? pull.scaleInPlace(12 / speed) : pull);
    }
  }

  setVelocity(v: Vector3): void {
    for (const p of this.parts) p.body.setLinearVelocity(v);
  }

  /** Time runs at `pace` from now on, `k` times as fast as before. */
  setPace(pace: number, k: number): void {
    for (const p of this.parts) {
      if (k !== 1) rescale(p.body, k);
      p.body.setGravityFactor(pace * pace);
    }
  }

  /** Read the bodies back into bone rotations relative to the torso. */
  writePose(out: Pose): void {
    out.rotation.set(this.rest.pose.rotation);
    out.hips.set(this.rest.pose.hips);
    const toTorso = Quaternion.Inverse(this.owner.view.mesh.rotationQuaternion ?? Quaternion.Identity());
    const solved = new Map<string, Quaternion>();
    for (const part of this.parts) {
      const inTorso = toTorso.multiply(part.node.rotationQuaternion ?? Quaternion.Identity());
      solved.set(part.def.bone, inTorso);
      const parent = part.def.on
        ? solved.get(part.def.on)
        : this.rest.bones[this.rig.pack.skeleton[part.bone].parent].rotation;
      if (!parent) continue;
      Quaternion.Inverse(parent).multiply(inTorso).toArray(out.rotation, part.bone * 4);
    }
  }

  dispose(): void {
    for (const p of this.parts) {
      p.joint.dispose();
      this.physics.owners.delete(p.body);
      p.body.dispose();
      p.shape.dispose();
      p.node.dispose();
    }
    this.parts.length = 0;
  }

  private build(def: PartDef, velocity: Vector3): Part {
    const { scene, scale: s } = this;
    const bone = this.rig.bone(def.bone);
    const rest = this.rest.bones[bone];
    const torso = this.owner.view.mesh;
    const torsoRotation = torso.rotationQuaternion ?? Quaternion.Identity();
    // Joint in the torso's frame.
    const joint = rest.position.scale(s).addInPlaceFromFloats(0, -this.feet, 0);

    const node = new TransformNode(def.bone, scene);
    node.position = joint.applyRotationQuaternion(torsoRotation).addInPlace(torso.position);
    node.rotationQuaternion = torsoRotation.multiply(rest.rotation);

    // Capsule from the joint along the bone, whose own +y runs down the limb.
    const [length, radius] = this.rig.pack.body.limbs[def.bone.split('.')[0]];
    const r = radius * s;
    const shape = new PhysicsShapeCapsule(new Vector3(0, r * 0.5, 0), new Vector3(0, Math.max(length * s - r, r * 0.6), 0), r, scene);
    shape.material = { friction: 0.6, restitution: 0.1 };
    shape.filterMembershipMask = Layer.Limb;
    shape.filterCollideMask = COLLIDES[Layer.Limb];
    const body = new PhysicsBody(node, PhysicsMotionType.DYNAMIC, false, scene);
    body.shape = shape;
    body.setMassProperties({ ...body.computeMassProperties(), mass: def.mass * s });
    body.setAngularDamping(3);
    body.setLinearDamping(0.05);
    body.setLinearVelocity(velocity);
    body.setEventMask(this.physics.plugin._hknp.EventType.COLLISION_STARTED.value);
    this.physics.owners.set(body, this.owner);

    const on = def.on ? this.parts.find((p) => p.def.bone === def.on) : undefined;
    const parentRest = on ? this.rest.bones[on.bone] : undefined;
    const intoParent = parentRest ? Quaternion.Inverse(parentRest.rotation) : Quaternion.Identity();
    const relative = intoParent.multiply(rest.rotation);
    const pivotA = parentRest
      ? rest.position.subtract(parentRest.position).scaleInPlace(s).applyRotationQuaternion(intoParent)
      : joint;
    const limit = (axis: PhysicsConstraintAxis, by: number) => ({ axis, minLimit: -by, maxLimit: by });
    const constraint = new Physics6DoFConstraint(
      {
        pivotA,
        pivotB: Vector3.Zero(),
        // The joint's x axis runs along the limb, so "angular x" is twist.
        axisA: new Vector3(0, 1, 0).applyRotationQuaternion(relative),
        perpAxisA: new Vector3(1, 0, 0).applyRotationQuaternion(relative),
        axisB: new Vector3(0, 1, 0),
        perpAxisB: new Vector3(1, 0, 0),
        collision: false,
      },
      [
        limit(PhysicsConstraintAxis.LINEAR_X, 0),
        limit(PhysicsConstraintAxis.LINEAR_Y, 0),
        limit(PhysicsConstraintAxis.LINEAR_Z, 0),
        limit(PhysicsConstraintAxis.ANGULAR_X, def.twist),
        limit(PhysicsConstraintAxis.ANGULAR_Y, def.swing),
        limit(PhysicsConstraintAxis.ANGULAR_Z, def.swing),
      ],
      scene,
    );
    (on?.body ?? this.owner.body).addConstraint(body, constraint);
    return { def, bone, node, body, shape, joint: constraint };
  }
}

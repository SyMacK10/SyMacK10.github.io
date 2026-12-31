import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  PhysicsShapeBox,
  PhysicsShapeContainer,
  PhysicsShapeCylinder,
  type PhysicsShape,
} from '@babylonjs/core/Physics/v2/physicsShape';
import { PROPS, lookup, type PropDef } from '../data';
import { vec3 } from '../core/math';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import { Entity, type EntityOptions } from './Entity';
import type { ViewFactory } from './EntityView';
import type { Scene } from '@babylonjs/core/scene';

function buildShape(def: PropDef, scene: Scene): { shape: PhysicsShape; childShapes: PhysicsShape[] } {
  const material = { friction: def.friction, restitution: def.restitution };
  const boxes = def.parts.map((p) => {
    const at = vec3(p.offset);
    const up = new Vector3(0, p.size[1] / 2, 0);
    const box = p.round
      ? new PhysicsShapeCylinder(at.subtract(up), at.add(up), p.size[0] / 2, scene)
      : new PhysicsShapeBox(at, Quaternion.Identity(), vec3(p.size), scene);
    box.material = material;
    return box;
  });
  if (boxes.length === 1) return { shape: boxes[0], childShapes: [] };
  const container = new PhysicsShapeContainer(scene);
  container.material = material;
  for (const box of boxes) container.addChild(box);
  return { shape: container, childShapes: boxes };
}

export function propBounds(def: PropDef): { half: Vector3; center: Vector3 } {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = min.scale(-1);
  for (const part of def.parts) {
    const half = vec3(part.size).scale(0.5);
    const offset = vec3(part.offset);
    min.minimizeInPlace(offset.subtract(half));
    max.maximizeInPlace(offset.add(half));
  }
  return { half: max.subtract(min).scale(0.5), center: max.add(min).scale(0.5) };
}

/** Everything an entity needs to become this kind of prop. */
export function propOptions(views: ViewFactory, type: string, position: Vector3, yaw: number): EntityOptions {
  const def = lookup(PROPS, type, 'prop');
  const view = views.prop(type, def, position);
  view.mesh.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
  const { half, center } = propBounds(def);
  return {
    kind: 'prop',
    type,
    view,
    ...buildShape(def, views.scene),
    weight: def.weight,
    health: def.health,
    half,
    boxCenter: center,
    layer: Layer.Prop,
    angularDamping: def.parts.some((p) => p.round) ? 0.8 : undefined,
  };
}

export function createProp(
  physics: PhysicsWorld,
  views: ViewFactory,
  type: string,
  position: Vector3,
  yaw: number,
): Entity {
  return new Entity(physics, propOptions(views, type, position, yaw));
}

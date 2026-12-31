import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsShapeBox, PhysicsShapeContainer, type PhysicsShape } from '@babylonjs/core/Physics/v2/physicsShape';
import { PROPS, lookup, type PropDef } from '../data';
import { vec3 } from '../core/math';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import { Entity } from './Entity';
import { EntityView, type ViewFactory } from './EntityView';
import type { Scene } from '@babylonjs/core/scene';

function buildShape(def: PropDef, scene: Scene): { shape: PhysicsShape; childShapes: PhysicsShape[] } {
  const material = { friction: def.friction, restitution: def.restitution };
  const boxes = def.parts.map((p) => {
    const box = new PhysicsShapeBox(vec3(p.offset), Quaternion.Identity(), vec3(p.size), scene);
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

export function createProp(
  physics: PhysicsWorld,
  views: ViewFactory,
  type: string,
  position: Vector3,
  yaw: number,
): Entity {
  const def = lookup(PROPS, type, 'prop');
  const archetype = views.archetype(
    type,
    def.parts.map((p) => ({ kind: 'box', size: p.size, offset: p.offset })),
    def.color,
  );
  const view = new EntityView(views, archetype, type, position);
  view.mesh.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
  const { half, center } = propBounds(def);
  return new Entity(physics, {
    kind: 'prop',
    type,
    view,
    ...buildShape(def, views.scene),
    weight: def.weight,
    health: def.health,
    half,
    boxCenter: center,
    layer: Layer.Prop,
  });
}

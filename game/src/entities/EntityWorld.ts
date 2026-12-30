import type { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import type { Entity } from './Entity';

/** Every live physics entity, with lookup by body. */
export class EntityWorld {
  readonly all = new Set<Entity>();
  private readonly byBody = new Map<PhysicsBody, Entity>();

  add<T extends Entity>(entity: T): T {
    this.all.add(entity);
    this.byBody.set(entity.body, entity);
    return entity;
  }

  remove(entity: Entity): void {
    this.all.delete(entity);
    this.byBody.delete(entity.body);
    entity.dispose();
  }

  fromBody(body: PhysicsBody | undefined): Entity | undefined {
    return body && this.byBody.get(body);
  }

  clear(): void {
    for (const entity of [...this.all]) this.remove(entity);
  }
}

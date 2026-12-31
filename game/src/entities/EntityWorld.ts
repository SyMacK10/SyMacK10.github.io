import type { Entity } from './Entity';

/** Every live physics entity. */
export class EntityWorld {
  readonly all = new Set<Entity>();

  add<T extends Entity>(entity: T): T {
    this.all.add(entity);
    return entity;
  }

  remove(entity: Entity): void {
    this.all.delete(entity);
    entity.dispose();
  }

  clear(): void {
    for (const entity of [...this.all]) this.remove(entity);
  }
}

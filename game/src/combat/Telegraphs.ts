import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

/** Violet is a memory: it has not happened yet today. */
export type MarkKind = 'warning' | 'memory';

interface Mark {
  rim: Mesh;
  fill: Mesh;
  time: number;
  total: number;
  radius: number;
  onEnd: () => void;
}

const LIFT = 0.07;

/** Red rings on the ground: something lands here when the fill reaches the rim. */
export class Telegraphs {
  onAdd: ((ground: Vector3, kind: MarkKind) => void) | undefined;
  private live: Mark[] = [];
  private readonly pool: { rim: Mesh; fill: Mesh }[] = [];
  private readonly materials: Record<MarkKind, StandardMaterial>;

  constructor(private readonly scene: Scene) {
    const material = (name: string, color: Color3) => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.emissiveColor = color;
      m.alpha = 0.5;
      m.transparencyMode = Material.MATERIAL_ALPHABLEND;
      m.backFaceCulling = false;
      m.zOffset = -2;
      return m;
    };
    this.materials = {
      warning: material('telegraph', new Color3(1, 0.16, 0.1)),
      memory: material('telegraph-memory', new Color3(0.66, 0.36, 1)),
    };
  }

  get count(): number {
    return this.live.length;
  }

  add(ground: Vector3, radius: number, seconds: number, onEnd: () => void, kind: MarkKind = 'warning'): void {
    const { rim, fill } = this.pool.pop() ?? this.build();
    for (const mesh of [rim, fill]) {
      mesh.setEnabled(true);
      mesh.material = this.materials[kind];
      mesh.position.copyFrom(ground);
      mesh.position.y += LIFT;
    }
    rim.scaling.set(radius, 1, radius);
    fill.scaling.setAll(0.01);
    this.live.push({ rim, fill, time: 0, total: seconds, radius, onEnd });
    this.onAdd?.(ground, kind);
  }

  update(dt: number): void {
    if (this.live.length === 0) return;
    const done: Mark[] = [];
    this.live = this.live.filter((mark) => {
      mark.time += dt;
      mark.fill.scaling.setAll(Math.max(0.01, mark.radius * Math.min(1, mark.time / mark.total)));
      if (mark.time < mark.total) return true;
      done.push(mark);
      return false;
    });
    for (const mark of done) {
      this.recycle(mark);
      mark.onEnd();
    }
  }

  /** Undo the last one, as if it had never been. */
  takeBack(): void {
    const mark = this.live.pop();
    if (mark) this.recycle(mark);
  }

  clear(): void {
    for (const mark of this.live) this.recycle(mark);
    this.live = [];
  }

  private recycle({ rim, fill }: Mark): void {
    rim.setEnabled(false);
    fill.setEnabled(false);
    this.pool.push({ rim, fill });
  }

  private build(): { rim: Mesh; fill: Mesh } {
    const rim = CreateTorus('mark-rim', { diameter: 2, thickness: 0.06, tessellation: 36 }, this.scene);
    const fill = CreateDisc('mark-fill', { radius: 1, tessellation: 36 }, this.scene);
    fill.rotation.x = Math.PI / 2;
    for (const mesh of [rim, fill]) {
      mesh.isPickable = false;
    }
    return { rim, fill };
  }
}

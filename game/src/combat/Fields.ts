import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { damp } from '../core/math';

/** Grows and shrinks smoothly, so the edge can be outrun. */
const RATE = 5;

interface Field {
  root: TransformNode;
  /** Wanted and current radius. */
  want: number;
  radius: number;
  center: Vector3;
}

/** Bubbles in which something is not as it is outside: the player's powers do not work, or time runs slower. */
export class Fields {
  private readonly live = new Map<unknown, Field>();
  private readonly shell: StandardMaterial;
  private readonly rim: StandardMaterial;

  constructor(
    private readonly scene: Scene,
    color = new Color3(1, 0.22, 0.2),
    name = 'field',
  ) {
    const material = (name: string, alpha: number) => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.emissiveColor = color;
      m.alpha = alpha;
      m.transparencyMode = Material.MATERIAL_ALPHABLEND;
      m.backFaceCulling = false;
      m.disableDepthWrite = true;
      return m;
    };
    this.shell = material(`${name}-shell`, 0.1);
    this.rim = material(`${name}-rim`, 0.7);
  }

  /** Keep `owner`'s field at this place and size; a radius of 0 lets it fade. */
  set(owner: unknown, center: Vector3, floor: number, radius: number): void {
    let field = this.live.get(owner);
    if (!field) {
      if (radius <= 0) return;
      field = { root: this.build(), want: 0, radius: 0.1, center: new Vector3() };
      this.live.set(owner, field);
    }
    field.want = radius;
    field.center.copyFrom(center);
    field.root.position.set(center.x, floor + 0.08, center.z);
  }

  drop(owner: unknown): void {
    const field = this.live.get(owner);
    if (!field) return;
    field.root.dispose(false, false);
    this.live.delete(owner);
  }

  covers(p: Vector3): boolean {
    for (const f of this.live.values()) {
      if (f.radius > 0.5 && Vector3.Distance(f.center, p) < f.radius) return true;
    }
    return false;
  }

  update(dt: number): void {
    for (const [owner, f] of this.live) {
      f.radius += (f.want - f.radius) * damp(RATE, dt);
      if (f.want <= 0 && f.radius < 0.2) {
        this.drop(owner);
        continue;
      }
      f.root.scaling.setAll(f.radius);
    }
  }

  clear(): void {
    for (const owner of [...this.live.keys()]) this.drop(owner);
  }

  private build(): TransformNode {
    const root = new TransformNode('field', this.scene);
    const shell = CreateSphere('field-shell', { diameter: 2, segments: 10 }, this.scene);
    shell.material = this.shell;
    const rim = CreateTorus('field-rim', { diameter: 2, thickness: 0.025, tessellation: 40 }, this.scene);
    rim.material = this.rim;
    for (const mesh of [shell, rim]) {
      mesh.parent = root;
      mesh.isPickable = false;
    }
    return root;
  }
}

import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

const COLORS = {
  aim: [new Color3(1, 0.2, 0.15), 0.45],
  shot: [new Color3(1, 0.85, 0.7), 0.95],
  link: [new Color3(1, 0.4, 0.3), 0.5],
  pull: [new Color3(0.7, 0.42, 1), 0.85],
  arc: [new Color3(0.86, 0.93, 1), 0.95],
} satisfies Record<string, [Color3, number]>;
export type BeamColor = keyof typeof COLORS;

/** Straight lines of light. Ask for each one again every step: those nobody asked for go out. */
export class Beams {
  private readonly pool: Mesh[] = [];
  private readonly materials: Record<BeamColor, StandardMaterial>;
  private used = 0;

  constructor(private readonly scene: Scene) {
    this.materials = Object.fromEntries(
      Object.entries(COLORS).map(([name, [color, alpha]]) => {
        const m = new StandardMaterial(`beam-${name}`, scene);
        m.disableLighting = true;
        m.emissiveColor = color;
        m.alpha = alpha;
        m.transparencyMode = Material.MATERIAL_ALPHABLEND;
        m.fogEnabled = false;
        return [name, m];
      }),
    ) as Record<BeamColor, StandardMaterial>;
  }

  get count(): number {
    return this.used;
  }

  /** Before each step. */
  begin(): void {
    this.used = 0;
  }

  show(from: Vector3, to: Vector3, width: number, color: BeamColor): void {
    let mesh = this.pool[this.used];
    if (!mesh) {
      mesh = CreateBox('beam', { size: 1 }, this.scene);
      mesh.isPickable = false;
      mesh.rotationQuaternion = Quaternion.Identity();
      this.pool.push(mesh);
    }
    this.used++;
    const along = to.subtract(from);
    const length = along.length();
    mesh.material = this.materials[color];
    mesh.position.copyFrom(from).addInPlace(to).scaleInPlace(0.5);
    mesh.scaling.set(width, width, Math.max(0.01, length));
    Quaternion.RotationYawPitchRollToRef(
      Math.atan2(along.x, along.z),
      -Math.atan2(along.y, Math.hypot(along.x, along.z)),
      0,
      mesh.rotationQuaternion as Quaternion,
    );
    mesh.setEnabled(true);
  }

  /** After each step. */
  end(): void {
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].setEnabled(false);
  }

  clear(): void {
    this.begin();
    this.end();
  }
}

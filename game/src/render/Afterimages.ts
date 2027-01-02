import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Game } from '../Game';

const COUNT = 4;
const LASTS = 0.55;

interface Image {
  mesh: Mesh;
  skeleton: Skeleton;
  material: StandardMaterial;
  left: number;
}

/** Where the player was a moment ago, in light: what they shoot at after a dash. */
export class Afterimages {
  private images: Image[] = [];
  /** What the player looked like when these were made. */
  private corners = 0;
  private next = 0;
  /** Images still to be taken on the way, and the distance between two of them. */
  private due = 0;
  private gap = 0;
  private since = 0;

  constructor(private readonly game: Game) {
    game.events.on('dash', () => {
      this.take();
      this.due = COUNT - 1;
      this.gap = 0.07;
      this.since = 0;
    });
    game.events.on('rewind', () => this.take());
  }

  /** Have them there before they are needed. */
  rehearse(): void {
    const { skin } = this.game.player.look.view;
    const corners = skin.getTotalVertices();
    if (this.images.length > 0 && corners === this.corners) return;
    for (const { mesh, skeleton, material } of this.images) {
      mesh.dispose();
      skeleton.dispose();
      material.dispose();
    }
    this.corners = corners;
    this.images = Array.from({ length: COUNT }, (_, i) => this.build(i));
  }

  update(dt: number): void {
    if (this.due > 0) {
      this.since += dt;
      if (this.since >= this.gap) {
        this.since = 0;
        this.due--;
        this.take();
      }
    }
    for (const image of this.images) {
      if (image.left <= 0) continue;
      image.left -= dt;
      image.material.alpha = 0.55 * Math.max(0, image.left / LASTS) ** 1.5;
      if (image.left <= 0) image.mesh.setEnabled(false);
    }
  }

  private take(): void {
    this.rehearse();
    const { view } = this.game.player.look;
    const image = this.images[this.next++ % COUNT];
    const source = view.skin.skeleton;
    if (!image || !source) return;
    source.bones.forEach((bone, i) => image.skeleton.bones[i].updateMatrix(bone.getLocalMatrix().clone(), false, true));
    view.skin.computeWorldMatrix(true).decompose(image.mesh.scaling, (image.mesh.rotationQuaternion ??= view.mesh.rotationQuaternion!.clone()), image.mesh.position);
    image.left = LASTS;
    image.mesh.setEnabled(true);
  }

  private build(i: number): Image {
    const { scene } = this.game;
    const { view } = this.game.player.look;
    const mesh = view.skin.clone(`afterimage-${i}`, null, true);
    const skeleton = view.bones(`afterimage-${i}`);
    const material = new StandardMaterial(`afterimage-${i}`, scene);
    material.disableLighting = true;
    material.emissiveColor = new Color3(0.3, 0.8, 1);
    material.transparencyMode = Material.MATERIAL_ALPHABLEND;
    material.alphaMode = Constants.ALPHA_ADD;
    material.alpha = 0.5;
    // A copy goes along with whatever the original hangs on.
    mesh.parent = null;
    mesh.material = material;
    mesh.skeleton = skeleton;
    mesh.isVisible = true;
    mesh.receiveShadows = false;
    mesh.setEnabled(false);
    return { mesh, skeleton, material, left: 0 };
  }
}

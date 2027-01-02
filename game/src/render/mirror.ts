import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { CityLooks } from '../city/CityLooks';

/** Share of the screen's width and height. Water on asphalt is never sharp. */
const SCALE = 0.5;

/** Draws the street upside down for the wet ground to show. */
export class Mirror {
  private readonly texture: MirrorTexture;
  private looks: CityLooks | null = null;
  private on = false;

  /** `seen` lists what shows in it, anew for each picture. */
  constructor(
    private readonly scene: Scene,
    seen: () => AbstractMesh[],
  ) {
    const t = new MirrorTexture('wet-street', { ratio: SCALE }, scene, true);
    t.mirrorPlane = new Plane(0, -1, 0, 0.03);
    t.getCustomRenderList = seen;
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
    // Nothing is below the ground, so nothing has to be cut off there, which would take shaders of its own.
    t.onBeforeRenderObservable.add(() => (scene.clipPlane = null));
    this.texture = t;
  }

  /** For this city, or for none. */
  show(looks: CityLooks | null): void {
    if (this.looks && looks !== this.looks) this.hand(this.looks, false);
    this.looks = looks;
    this.apply();
  }

  set(on: boolean): void {
    this.on = on;
    this.apply();
  }

  private apply(): void {
    const on = this.on && this.looks !== null;
    const targets = this.scene.customRenderTargets;
    const at = targets.indexOf(this.texture);
    if (on && at < 0) targets.push(this.texture);
    if (!on && at >= 0) targets.splice(at, 1);
    if (this.looks) this.hand(this.looks, on);
  }

  private hand(looks: CityLooks, on: boolean): void {
    if ((looks.mirror.texture !== null) === on) return;
    looks.mirror.texture = on ? this.texture : null;
    looks.refresh();
  }
}

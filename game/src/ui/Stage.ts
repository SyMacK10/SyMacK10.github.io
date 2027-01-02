import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { damp, lerp } from '../core/math';
import type { Game } from '../Game';

/** Far above every level, where there is nothing but sky. */
const HIGH = 400;
/** Where across the screen the hero stands: 0 is the middle, 1 the right edge. */
const ASIDE = 0.42;
const FACING = 0.42;

/** Puts the hero in the picture while a menu is up: in the street for the title, or alone for the character creator. */
export class Stage {
  /** 0 shows the whole hero, 1 only the face. */
  close = 0;
  private near = 0;
  private turn = 0;
  private time = 0;
  private floor: Mesh | null = null;

  constructor(private readonly game: Game) {}

  /** Before the day begins: the hero, from behind, and the street ahead. */
  street(dt: number): void {
    this.pose(dt, this.game.player.position);
    for (const e of this.game.entities.all) e.updateView(dt);
    const { player, camera } = this.game;
    const feet = player.position.add(new Vector3(0, -player.halfHeight, 0));
    const sway = Math.sin(this.time * 0.16);
    const from = feet.add(new Vector3(-0.75 + sway * 0.22, 0.95 + sway * 0.05, -3.5));
    const at = feet.add(new Vector3(-0.75 - this.aside(3.5) + sway * 0.1, 1.45, 6));
    camera.film(from, at);
  }

  /** The hero on their own, turned towards the viewer. */
  mirror(dt: number): void {
    const at = this.game.player.position.clone();
    at.y = HIGH;
    this.pose(dt, at);
    this.ground(at);
    this.near += (this.close - this.near) * damp(5, dt);
    const { camera, player } = this.game;
    const angle = Math.PI + FACING + this.turn;
    player.look.view.mesh.rotationQuaternion?.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
    const away = lerp(3.1, 1.15, this.near);
    const y = lerp(-0.04, 0.66, this.near);
    const shift = -this.aside(away);
    camera.film(at.add(new Vector3(shift, y + lerp(0.15, 0.05, this.near), -away)), at.add(new Vector3(shift, y, 0)));
  }

  /** Turn the hero, in radians. */
  spin(by: number): void {
    this.turn += by;
  }

  leave(): void {
    this.turn = this.close = this.near = 0;
    this.floor?.setEnabled(false);
    this.game.player.syncView();
  }

  private pose(dt: number, at: Vector3): void {
    this.time += dt;
    const { player } = this.game;
    player.setAlpha(1);
    player.look.stand(dt);
    player.look.view.mesh.position.copyFrom(at);
  }

  /** How far the camera has to move over at this distance; not at all on a narrow screen. */
  private aside(distance: number): number {
    const { camera, scene } = this.game;
    const ratio = scene.getEngine().getAspectRatio(camera.camera);
    return ratio < 1.2 ? 0 : ASIDE * Math.tan(camera.camera.fov / 2) * ratio * distance;
  }

  private ground(at: Vector3): void {
    if (!this.floor) {
      const { scene } = this.game;
      const texture = new DynamicTexture('mirror-floor', 256, scene, true);
      const g = texture.getContext() as CanvasRenderingContext2D;
      const fade = g.createRadialGradient(128, 128, 6, 128, 128, 128);
      fade.addColorStop(0, 'rgb(20 22 34 / 0.75)');
      fade.addColorStop(0.2, 'rgb(20 22 34 / 0.3)');
      fade.addColorStop(1, 'rgb(20 22 34 / 0)');
      g.fillStyle = fade;
      g.fillRect(0, 0, 256, 256);
      texture.update();
      texture.hasAlpha = true;
      const m = new StandardMaterial('mirror-floor', scene);
      m.diffuseTexture = texture;
      m.useAlphaFromDiffuseTexture = true;
      m.disableLighting = true;
      m.emissiveColor = Color3.White();
      m.fogEnabled = false;
      this.floor = CreateDisc('mirror-floor', { radius: 1.7 }, scene);
      this.floor.material = m;
      this.floor.rotation.x = Math.PI / 2;
      this.floor.isPickable = false;
    }
    this.floor.setEnabled(true);
    this.floor.position.copyFrom(at);
    this.floor.position.y -= this.game.player.halfHeight;
  }
}

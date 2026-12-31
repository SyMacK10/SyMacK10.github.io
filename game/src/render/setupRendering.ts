import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Game } from '../Game';

/** Lights, shadows and the grid texture: everything that needs a real GPU. */
export function setupRendering(game: Game, halfSize: number): void {
  const { scene, plaza, player, views } = game;
  scene.clearColor = new Color4(0.66, 0.72, 0.8, 1);
  scene.skipPointerMovePicking = true;
  scene.autoClear = true;

  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  sky.intensity = 0.65;
  sky.groundColor = new Color3(0.4, 0.4, 0.44);

  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.35).normalize(), scene);
  sun.intensity = 0.75;
  sun.position = sun.direction.scale(-60);
  // The room never changes size, so fit the shadow map once.
  sun.autoUpdateExtends = false;
  const reach = halfSize * 1.45;
  sun.orthoLeft = -reach;
  sun.orthoRight = reach;
  sun.orthoTop = reach;
  sun.orthoBottom = -reach;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 130;

  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.002;
  shadows.normalBias = 0.02;
  shadows.addShadowCaster(plaza.mesh);
  shadows.addShadowCaster(player.mesh);
  views.onCaster = (mesh) => shadows.addShadowCaster(mesh, false);
  plaza.mesh.receiveShadows = true;

  plaza.material.diffuseTexture = gridTexture(game);
  plaza.material.freeze();
}

/** One-metre tiles with a faint border: gives grey geometry a sense of scale and speed. */
function gridTexture(game: Game): Texture {
  const size = 256;
  const texture = new DynamicTexture('grid', size * 2, game.scene, true);
  const g = texture.getContext();
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      g.fillStyle = (x + y) % 2 ? '#dcdcdc' : '#e8e8e8';
      g.fillRect(x * size, y * size, size, size);
    }
  }
  g.fillStyle = '#b8b8b8';
  g.fillRect(0, 0, size * 2, 5);
  g.fillRect(0, 0, 5, size * 2);
  texture.update();
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = texture.vScale = 0.5;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { Game } from '../Game';
import { Effects } from './Effects';

const HAZE = new Color3(0.8, 0.86, 0.93);
const ZENITH = new Color3(0.32, 0.55, 0.86);
/** Shadows are drawn this far around the player and no farther. */
const SHADOW_REACH = 34;
const SHADOW_MAP = 2048;

/** Lights, shadows, sky and effects: everything that needs a real GPU. */
export function setupRendering(game: Game, atlasUrl: string): void {
  const { scene, player, views, surface } = game;
  scene.clearColor = Color4.FromColor3(HAZE, 1);
  scene.skipPointerMovePicking = true;
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = HAZE;
  scene.fogStart = 45;
  scene.fogEnd = 130;
  game.materials.setAtlas(atlasUrl);

  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.72;
  ambient.diffuse = new Color3(0.95, 0.97, 1);
  ambient.groundColor = new Color3(0.5, 0.46, 0.46);

  const sun = new DirectionalLight('sun', new Vector3(-0.55, -1, 0.4).normalize(), scene);
  sun.intensity = 0.85;
  sun.diffuse = new Color3(1, 0.95, 0.85);
  sun.autoUpdateExtends = false;
  sun.orthoLeft = sun.orthoBottom = -SHADOW_REACH;
  sun.orthoRight = sun.orthoTop = SHADOW_REACH;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 110;

  const shadows = new ShadowGenerator(SHADOW_MAP, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.002;
  shadows.normalBias = 0.02;
  shadows.addShadowCaster(player.look.view.skin);
  views.onCaster = (mesh) => {
    shadows.addShadowCaster(mesh, false);
    // The generator does not notice a mesh going away.
    mesh.onDisposeObservable.addOnce(() => shadows.removeShadowCaster(mesh, false));
  };
  const casters = new Set<AbstractMesh>();
  game.onLevel = (level) => {
    for (const mesh of casters) shadows.removeShadowCaster(mesh, false);
    casters.clear();
    for (const mesh of [level.mesh, ...level.scenery]) {
      shadows.addShadowCaster(mesh, false);
      casters.add(mesh);
    }
  };

  surface.diffuseTexture = gridTexture(game);

  const sky = buildSky(scene);
  const effects = new Effects(game);
  const texel = (SHADOW_REACH * 2) / SHADOW_MAP;
  scene.onBeforeRenderObservable.add(() => {
    const eye = game.camera.position;
    sky.position.copyFrom(eye);
    // Whole-texel steps, or shadow edges would crawl as the player walks.
    const p = player.position;
    const ahead = game.camera.forward;
    const snap = (v: number) => Math.round(v / (texel * 8)) * texel * 8;
    sun.position.set(snap(p.x + ahead.x * 14), 0, snap(p.z + ahead.z * 14)).subtractInPlace(sun.direction.scale(55));
    effects.update(scene.getEngine().getDeltaTime() / 1000);
  });
}

/** A dome that fades from haze at the horizon, where fog hides the street's end, to blue overhead. */
function buildSky(scene: Scene): AbstractMesh {
  const dome = CreateSphere('sky', { diameter: 360, segments: 12, sideOrientation: 1 }, scene);
  const p = dome.getVerticesData(VertexBuffer.PositionKind) ?? [];
  const colors = new Float32Array((p.length / 3) * 4);
  for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
    const up = Math.min(1, Math.max(0, p[i + 1] / 180 - 0.04) * 1.8);
    const c = Color3.Lerp(HAZE, ZENITH, up);
    colors.set([c.r, c.g, c.b, 1], j);
  }
  dome.setVerticesData(VertexBuffer.ColorKind, colors);
  const m = new StandardMaterial('sky-mat', scene);
  m.disableLighting = true;
  m.emissiveColor = Color3.White();
  m.fogEnabled = false;
  m.disableDepthWrite = true;
  dome.material = m;
  dome.isPickable = false;
  dome.infiniteDistance = false;
  dome.renderingGroupId = 0;
  dome.alwaysSelectAsActiveMesh = true;
  return dome;
}

/** Two-metre slabs with a faint border: gives plain geometry a sense of scale and speed. */
function gridTexture(game: Game): Texture {
  const size = 256;
  const texture = new DynamicTexture('grid', size * 2, game.scene, true);
  const g = texture.getContext();
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      g.fillStyle = (x + y) % 2 ? '#f3f3f3' : '#ffffff';
      g.fillRect(x * size, y * size, size, size);
    }
  }
  g.fillStyle = '#d9d9d9';
  g.fillRect(0, 0, size * 2, 4);
  g.fillRect(0, 0, 4, size * 2);
  texture.update();
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = texture.vScale = 0.25;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

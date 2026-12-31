import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Theme } from '../data';
import type { Game } from '../Game';
import type { PlacedModel } from '../world/LevelDef';
import { Effects } from './Effects';

const LAMP = 'ceilinglight';

interface Weather {
  /** Colour of the fog and the horizon, and of the sky overhead. */
  haze: Color3;
  zenith: Color3;
  /** Where the fog begins and where nothing is left to see. */
  fog: [number, number];
  ambient: number;
  tint: Color3;
  bounce: Color3;
  sun: number;
  sunColor: Color3;
  from: Vector3;
}

/** The day goes by on the way through the city: morning street, underground, afternoon yard, dusk on the bridge. */
const WEATHER: Record<Theme, Weather> = {
  street: {
    haze: new Color3(0.8, 0.86, 0.93),
    zenith: new Color3(0.32, 0.55, 0.86),
    fog: [45, 130],
    ambient: 0.72,
    tint: new Color3(0.95, 0.97, 1),
    bounce: new Color3(0.5, 0.46, 0.46),
    sun: 0.85,
    sunColor: new Color3(1, 0.95, 0.85),
    from: new Vector3(-0.55, -1, 0.4),
  },
  subway: {
    haze: new Color3(0.12, 0.16, 0.19),
    zenith: new Color3(0.12, 0.16, 0.19),
    fog: [26, 92],
    ambient: 0.74,
    tint: new Color3(0.86, 0.97, 1),
    bounce: new Color3(0.42, 0.44, 0.5),
    sun: 0.42,
    sunColor: new Color3(1, 0.97, 0.88),
    from: new Vector3(-0.22, -1, 0.16),
  },
  yard: {
    haze: new Color3(0.97, 0.84, 0.68),
    zenith: new Color3(0.42, 0.6, 0.8),
    fog: [50, 140],
    ambient: 0.62,
    tint: new Color3(1, 0.93, 0.86),
    bounce: new Color3(0.5, 0.42, 0.4),
    sun: 1,
    sunColor: new Color3(1, 0.84, 0.6),
    from: new Vector3(-0.95, -0.9, 0.35),
  },
  bridge: {
    haze: new Color3(0.93, 0.6, 0.52),
    zenith: new Color3(0.2, 0.22, 0.48),
    fog: [60, 172],
    ambient: 0.64,
    tint: new Color3(0.9, 0.84, 1),
    bounce: new Color3(0.44, 0.36, 0.5),
    sun: 0.95,
    sunColor: new Color3(1, 0.7, 0.48),
    from: new Vector3(0.8, -0.75, -0.5),
  },
};
/** Shadows are drawn this far around the player and no farther. */
const SHADOW_REACH = 34;
const SHADOW_MAP = 2048;

export interface Rendering {
  /** Size of the shadow map, or 0 for no shadows. */
  setShadows(size: number): void;
}

/** Lights, shadows, sky and effects: everything that needs a real GPU. */
export function setupRendering(game: Game, atlasUrl: string): Rendering {
  const { scene, player, views, surface } = game;
  scene.skipPointerMovePicking = true;
  scene.fogMode = Scene.FOGMODE_LINEAR;
  game.materials.setAtlas(atlasUrl);

  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);

  const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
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
  let tubes: Mesh | null = null;
  const sky = buildSky(scene);
  const applyWeather = (w: Weather) => {
    scene.clearColor = Color4.FromColor3(w.haze, 1);
    scene.fogColor = w.haze;
    [scene.fogStart, scene.fogEnd] = w.fog;
    ambient.intensity = w.ambient;
    ambient.diffuse = w.tint;
    ambient.groundColor = w.bounce;
    sun.intensity = w.sun;
    sun.diffuse = w.sunColor;
    sun.direction = w.from.normalizeToNew();
    paintSky(sky, w);
  };
  applyWeather(WEATHER.street);
  game.onLevel = (level) => {
    applyWeather(WEATHER[game.theme]);
    for (const mesh of casters) shadows.removeShadowCaster(mesh, false);
    casters.clear();
    tubes?.dispose();
    const lamps = level.def.decor.filter((d) => d.model === LAMP);
    tubes = lamps.length > 0 ? lightTubes(scene, lamps) : null;
    for (const mesh of [level.mesh, ...level.scenery]) {
      if (mesh.name.startsWith(LAMP)) continue;
      shadows.addShadowCaster(mesh, false);
      casters.add(mesh);
    }
  };

  surface.diffuseTexture = gridTexture(game);

  const effects = new Effects(game);
  scene.onBeforeRenderObservable.add(() => {
    const eye = game.camera.position;
    sky.position.copyFrom(eye);
    // Whole-texel steps, or shadow edges would crawl as the player walks.
    const p = player.position;
    const ahead = game.camera.forward;
    const texel = (SHADOW_REACH * 2) / shadows.mapSize;
    const snap = (v: number) => Math.round(v / (texel * 8)) * texel * 8;
    sun.position.set(snap(p.x + ahead.x * 14), 0, snap(p.z + ahead.z * 14)).subtractInPlace(sun.direction.scale(55));
    effects.update(scene.getEngine().getDeltaTime() / 1000);
  });
  return {
    setShadows(size) {
      sun.shadowEnabled = size > 0;
      if (size > 0 && shadows.mapSize !== size) shadows.mapSize = size;
    },
  };
}

/** Fades from haze at the horizon, where fog hides the far end, to the colour overhead. */
function paintSky(dome: Mesh, { haze, zenith }: Weather): void {
  const p = dome.getVerticesData(VertexBuffer.PositionKind) ?? [];
  const colors = new Float32Array((p.length / 3) * 4);
  for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
    const up = Math.min(1, Math.max(0, p[i + 1] / 180 - 0.04) * 1.8);
    const c = Color3.Lerp(haze, zenith, up);
    colors.set([c.r, c.g, c.b, 1], j);
  }
  dome.setVerticesData(VertexBuffer.ColorKind, colors);
}

/** The bright part of the ceiling lights, which no light in the scene falls on. */
function lightTubes(scene: Scene, lamps: PlacedModel[]): Mesh {
  const m = new StandardMaterial('tube', scene);
  m.disableLighting = true;
  m.emissiveColor = new Color3(0.93, 1, 0.98);
  const mesh = CreateBox('tubes', { width: 0.44, height: 0.06, depth: 4.2 }, scene);
  mesh.material = m;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.thinInstanceAdd(lamps.map(({ pos: [x, y, z] }) => Matrix.Translation(x, y - 0.11, z)));
  mesh.onDisposeObservable.addOnce(() => m.dispose());
  return mesh;
}

function buildSky(scene: Scene): Mesh {
  const dome = CreateSphere('sky', { diameter: 360, segments: 12, sideOrientation: 1 }, scene);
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

import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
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
import { seeded } from '../core/random';
import type { Theme } from '../data';
import type { Game } from '../Game';
import type { PlacedModel } from '../world/LevelDef';
import { Effects } from './Effects';
import { environmentTexture, type Surroundings } from './environment';
import { Mirror } from './mirror';
import { Occlusion } from './occlusion';
import type { Detail } from './quality';
import { Rehearsal } from './Rehearsal';
import { installSoftShadows } from './softShadows';

const LAMP = 'ceilinglight';

interface Weather {
  /** Colour of the fog and the horizon, and of the sky overhead. */
  haze: Color3;
  zenith: Color3;
  /** Where the fog begins and where nothing is left to see. */
  fog: [number, number];
  /** Light from all around, and the colours that it is thrown back in by the ground and by what stands left and right. */
  ambient: number;
  ground: Color3;
  walls?: { color: Color3; height: number };
  towers?: Surroundings['towers'];
  sun: number;
  sunColor: Color3;
  from: Vector3;
  /** Width a shadow's edge gains with each metre between it and what casts it. */
  blur: number;
}

/** The day goes by on the way through the city: morning street, underground, afternoon yard, dusk on the bridge. The city has a day of its own. */
const WEATHER: Record<Theme, Weather> = {
  street: {
    haze: new Color3(0.8, 0.86, 0.93),
    zenith: new Color3(0.32, 0.55, 0.86),
    fog: [55, 160],
    ambient: 1.2,
    ground: new Color3(0.56, 0.54, 0.52),
    walls: { color: new Color3(0.6, 0.48, 0.4), height: 0.75 },
    sun: 3.7,
    sunColor: new Color3(1, 0.94, 0.82),
    from: new Vector3(-0.55, -1, 0.4),
    blur: 0.05,
  },
  subway: {
    haze: new Color3(0.12, 0.16, 0.19),
    zenith: new Color3(0.12, 0.16, 0.19),
    fog: [30, 110],
    ambient: 1,
    ground: new Color3(0.5, 0.52, 0.54),
    walls: { color: new Color3(0.56, 0.62, 0.62), height: 0.6 },
    sun: 1.9,
    sunColor: new Color3(1, 0.97, 0.88),
    from: new Vector3(-0.22, -1, 0.16),
    blur: 0.1,
  },
  yard: {
    haze: new Color3(0.97, 0.84, 0.68),
    zenith: new Color3(0.42, 0.6, 0.8),
    fog: [55, 165],
    ambient: 1,
    ground: new Color3(0.6, 0.52, 0.44),
    walls: { color: new Color3(0.55, 0.34, 0.28), height: 0.5 },
    sun: 4,
    sunColor: new Color3(1, 0.88, 0.7),
    from: new Vector3(-0.95, -0.9, 0.35),
    blur: 0.04,
  },
  bridge: {
    haze: new Color3(0.93, 0.6, 0.52),
    zenith: new Color3(0.2, 0.22, 0.48),
    fog: [65, 190],
    ambient: 1.3,
    ground: new Color3(0.36, 0.34, 0.44),
    sun: 4.4,
    sunColor: new Color3(1, 0.76, 0.6),
    from: new Vector3(0.8, -0.75, -0.5),
    blur: 0.035,
  },
  // After rain, under one closed cloud: light from everywhere and hardly a shadow.
  downtown: {
    haze: new Color3(0.6, 0.655, 0.705),
    zenith: new Color3(0.72, 0.76, 0.79),
    fog: [22, 245],
    ambient: 1.55,
    ground: new Color3(0.36, 0.36, 0.37),
    towers: { color: new Color3(0.4, 0.41, 0.43), away: 15, low: 38, high: 130 },
    sun: 1.15,
    sunColor: new Color3(0.94, 0.97, 1),
    from: new Vector3(-0.28, -1, 0.34),
    blur: 0.16,
  },
  // Lamps are all there is, and most of their light is already in the walls and the floor.
  underground: {
    haze: new Color3(0.07, 0.095, 0.105),
    zenith: new Color3(0.05, 0.07, 0.08),
    fog: [16, 125],
    ambient: 1.05,
    ground: new Color3(0.3, 0.31, 0.31),
    walls: { color: new Color3(0.36, 0.4, 0.39), height: 0.6 },
    sun: 0.8,
    sunColor: new Color3(1, 0.95, 0.84),
    from: new Vector3(-0.16, -1, 0.12),
    blur: 0.14,
  },
  // The light goes, and floodlights come on.
  railyard: {
    haze: new Color3(0.47, 0.5, 0.55),
    zenith: new Color3(0.5, 0.56, 0.64),
    fog: [20, 215],
    ambient: 1.5,
    ground: new Color3(0.3, 0.28, 0.26),
    towers: { color: new Color3(0.3, 0.31, 0.34), away: 60, low: 20, high: 90 },
    sun: 2.1,
    sunColor: new Color3(1, 0.9, 0.78),
    from: new Vector3(-0.5, -1, 0.3),
    blur: 0.12,
  },
  // Under the same cloud, with open water below it.
  river: {
    haze: new Color3(0.56, 0.61, 0.66),
    zenith: new Color3(0.66, 0.71, 0.76),
    fog: [24, 260],
    ambient: 1.4,
    ground: new Color3(0.32, 0.34, 0.35),
    towers: { color: new Color3(0.38, 0.39, 0.42), away: 26, low: 38, high: 130 },
    sun: 1.3,
    sunColor: new Color3(1, 0.95, 0.88),
    from: new Vector3(-0.34, -1, 0.3),
    blur: 0.15,
  },
};
const LAMPS = { color: new Color3(7, 7.6, 7.4), ceiling: new Color3(0.05, 0.06, 0.07) };
/** How bright the sky is around the sun, as a share of the sun's own colour. */
const GLOW = 1.6;

/** Shadows are drawn this far around the player and no farther. */
const SHADOW_REACH = 34;
/** How far one can see downtown. */
const CITY_SIGHT = 300;
const SHADOW_MAP = 2048;
/** How far arms and legs may stick out of the sphere around a body. */
const LIMBS = 1;
/** Things farther away than this leave no mark on a wet street: models with many corners, and others. */
const MIRROR_REACH = [22, 70];
const COSTLY = 9000;
/** From the sun to the nearest and the farthest thing that matters. */
const SHADOW_DEPTH = [1, 110];

export interface Rendering {
  setDetail(detail: Detail): void;
  /** Call before each picture. True once everything that may show up in this place has been drawn. */
  rehearse(): boolean;
}

/** Lights, shadows, sky and effects: everything that needs a real GPU. */
export function setupRendering(game: Game, atlasUrl: string): Rendering {
  const { scene, player, views, materials } = game;
  scene.skipPointerMovePicking = true;
  scene.fogMode = Scene.FOGMODE_LINEAR;
  // Keeps palette colours as they are and only tames what is brighter than white.
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  materials.setAtlas(atlasUrl);

  const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
  sun.autoUpdateExtends = false;
  sun.orthoLeft = sun.orthoBottom = -SHADOW_REACH;
  sun.orthoRight = sun.orthoTop = SHADOW_REACH;
  [sun.shadowMinZ, sun.shadowMaxZ] = SHADOW_DEPTH;

  const softening = installSoftShadows();
  const shadows = new ShadowGenerator(SHADOW_MAP, sun);
  shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.normalBias = 0.02;
  // Fade out towards the edge of the map.
  shadows.frustumEdgeFalloff = 0.25;
  shadows.addShadowCaster(player.look.view.skin);
  /** Whoever and whatever moves. */
  const bodies = new Set<AbstractMesh>();
  views.onCaster = (mesh) => {
    shadows.addShadowCaster(mesh, false);
    bodies.add(mesh);
    // The generator does not notice a mesh going away.
    mesh.onDisposeObservable.addOnce(() => {
      shadows.removeShadowCaster(mesh, false);
      bodies.delete(mesh);
    });
  };
  // Left to itself, the generator draws everything in the district, however far outside its map.
  const near: AbstractMesh[] = [];
  const middle = new Vector3();
  const nearby = (_: number, all: readonly AbstractMesh[] | null) => {
    const toMap = shadows.getTransformMatrix();
    near.length = 0;
    for (const mesh of all ?? []) {
      // Many in one, spread out over the street.
      if (mesh.hasThinInstances) {
        near.push(mesh);
        continue;
      }
      const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
      Vector3.TransformCoordinatesToRef(centerWorld, toMap, middle);
      const edge = 1 + (radiusWorld + LIMBS) / SHADOW_REACH;
      if (Math.abs(middle.x) < edge && Math.abs(middle.y) < edge) near.push(mesh);
    }
    return near;
  };
  const casters = new Set<AbstractMesh>();
  let tubes: Mesh | null = null;
  const sky = buildSky(scene);
  const sight = game.camera.camera.maxZ;
  const surroundings = new Map<Weather, BaseTexture>();
  const applyWeather = (w: Weather) => {
    scene.clearColor = Color4.FromColor3(w.haze, 1);
    scene.fogColor = w.haze;
    [scene.fogStart, scene.fogEnd] = w.fog;
    sun.intensity = w.sun;
    sun.diffuse = sun.specular = w.sunColor;
    sun.direction = w.from.normalizeToNew();
    shadows.contactHardeningLightSizeUVRatio = (w.blur * (SHADOW_DEPTH[1] - SHADOW_DEPTH[0])) / (SHADOW_REACH * 2);
    paintSky(sky, w);
    let around = surroundings.get(w);
    if (!around) surroundings.set(w, (around = environmentTexture(scene, surroundingsOf(w))));
    scene.environmentTexture = around;
    scene.environmentIntensity = w.ambient;
  };
  applyWeather(WEATHER.street);
  game.onLevel = (level) => {
    applyWeather(WEATHER[game.theme]);
    level.city?.looks.paint();
    level.city?.works?.paint();
    mirror.show(level.city?.looks ?? null);
    // The city is longer than any district.
    game.camera.camera.maxZ = level.city ? CITY_SIGHT : sight;
    sky.scaling.setAll(level.city ? CITY_SIGHT / sight : 1);
    for (const mesh of casters) shadows.removeShadowCaster(mesh, false);
    casters.clear();
    rehearsal.again();
    tubes?.dispose();
    const lamps = level.def.decor.filter((d) => d.model === LAMP);
    tubes = lamps.length > 0 ? lightTubes(scene, lamps) : null;
    for (const mesh of level.city ? level.city.casters : [level.mesh, ...level.scenery]) {
      if (mesh.name.startsWith(LAMP)) continue;
      shadows.addShadowCaster(mesh, false);
      casters.add(mesh);
    }
  };

  const slabs = slabTextures(scene);
  materials.surface.albedoTexture = slabs.color;

  const occlusion = Occlusion.create(scene, materials.occlusion);

  const reflected: AbstractMesh[] = [];
  const mirror = new Mirror(scene, () => {
    const { city } = game.level;
    reflected.length = 0;
    if (!city) return reflected;
    reflected.push(sky, ...city.reflected, player.look.view.skin);
    const { x, z } = game.camera.position;
    for (const mesh of bodies) {
      if (mesh === player.look.view.skin || !mesh.isEnabled() || !mesh.isVisible) continue;
      const p = mesh.getAbsolutePosition();
      const reach = mesh.getTotalIndices() > COSTLY ? MIRROR_REACH[0] : MIRROR_REACH[1];
      if (mesh.hasThinInstances || (Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach)) reflected.push(mesh);
    }
    return reflected;
  });

  const effects = new Effects(game);
  const rehearsal = new Rehearsal(game, effects);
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
    rehearse: () => rehearsal.step(),
    setDetail({ shadows: size, soften, relief, occlusion: looks, reflections }) {
      rehearsal.again();
      occlusion?.set(looks);
      mirror.set(reflections);
      materials.surface.bumpTexture = relief ? slabs.relief : null;
      sun.shadowEnabled = size > 0;
      if (size === 0) return;
      if (shadows.mapSize !== size) shadows.mapSize = size;
      const map = shadows.getShadowMap();
      if (map) map.getCustomRenderList = nearby;
      if (soften && softening) {
        shadows.useContactHardeningShadow = true;
        shadows.bias = 0.0005;
      } else {
        shadows.usePercentageCloserFiltering = true;
        // Coarser, and does not follow the slope of what it falls on.
        shadows.bias = 0.0025;
      }
    },
  };
}

function surroundingsOf(w: Weather): Surroundings {
  const light = (c: Color3) => c.toLinearSpace();
  const pale = (c: Color3) => {
    const l = light(c);
    const grey = 0.3 * l.r + 0.59 * l.g + 0.11 * l.b;
    return Color3.Lerp(l, new Color3(grey, grey, grey), 0.65);
  };
  return {
    haze: pale(w.haze),
    // Paler than it looks: the eye gets used to the colour of the day, a picture does not.
    zenith: pale(w.zenith),
    ground: light(w.ground),
    walls: w.walls && { color: light(w.walls.color), height: w.walls.height },
    towers: w.towers && { ...w.towers, color: light(w.towers.color) },
    lamps: w === WEATHER.subway || w === WEATHER.underground ? LAMPS : undefined,
    sun: w.from.normalizeToNew().negateInPlace(),
    glow: light(w.sunColor).scaleInPlace(GLOW),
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

/** Two-metre slabs with a faint border: gives plain geometry a sense of scale and speed. Coarse grain catches the light. */
function slabTextures(scene: Scene): { color: Texture; relief: Texture } {
  const size = 512;
  const color = new Uint8Array(size * size * 4).fill(255);
  const relief = new Uint8Array(size * size * 4).fill(255);
  const half = size / 2;
  // How high the ground is at each pixel, in pixels.
  const random = seeded(7);
  const grain = Float32Array.from({ length: size * size }, () => random() * 0.36);
  const joint = (i: number) => Math.min(i % half, half - 1 - (i % half));
  const height = (x: number, y: number) => {
    const edge = Math.min(joint(x & (size - 1)), joint(y & (size - 1)));
    return grain[(y & (size - 1)) * size + (x & (size - 1))] + Math.min(edge, 3) * 0.35;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      const edge = Math.min(joint(x), joint(y));
      const plain = Math.floor(x / half) + Math.floor(y / half) === 1 ? 255 : 243;
      color.fill((edge < 2 ? 217 : plain) - Math.round(grain[y * size + x] * 14), at, at + 3);
      const dx = height(x - 1, y) - height(x + 1, y);
      const dy = height(x, y - 1) - height(x, y + 1);
      const length = Math.hypot(dx, dy, 2);
      relief.set([127.5 + (dx / length) * 127.5, 127.5 + (dy / length) * 127.5, 127.5 + (2 / length) * 127.5], at);
    }
  }
  const make = (data: Uint8Array<ArrayBuffer>) => {
    const texture = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
    texture.uScale = texture.vScale = 0.25;
    texture.anisotropicFilteringLevel = 8;
    return texture;
  };
  return { color: make(color), relief: make(relief) };
}

import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import type { Material } from '@babylonjs/core/Materials/material';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { pbrPixelShader } from '@babylonjs/core/Shaders/pbr.fragment';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import manifest from '../src/assets/pack.json';
import finishes from '../src/data/finishes.json';
import { built } from '../src/city/models';
import { ENEMIES, PROPS } from '../src/data';
import { photograph, radiance, towards, type Surroundings } from '../src/render/environment';
import { atlasFinish, finishOf, finishTable, tableSpot, zoneFinish } from '../src/render/finish';
import { Occluded } from '../src/render/occluded';
import { DETAIL } from '../src/render/quality';
import { installSoftShadows } from '../src/render/softShadows';
import { castPack, createGame } from './harness';

const DAY: Surroundings = {
  haze: new Color3(0.6, 0.7, 0.8),
  zenith: new Color3(0.1, 0.3, 0.7),
  ground: new Color3(0.2, 0.15, 0.1),
  walls: { color: new Color3(0.4, 0.2, 0.1), height: 0.75 },
  sun: new Vector3(0, 0.8, 0.6),
  glow: new Color3(1, 1, 1),
};

describe('finishes', () => {
  it('has one for everything that can be built', () => {
    for (const model of Object.keys(manifest.meshes)) expect(() => finishOf(model), model).not.toThrow();
    // What is built in code says for each of its parts what it is made of.
    for (const { model } of Object.values(PROPS)) if (!built(model)) expect(() => finishOf(model), model).not.toThrow();
    for (const { model } of Object.values(ENEMIES)) if (model) expect(() => finishOf(model), model).not.toThrow();
    for (const surface of Object.keys(finishes.surfaces)) expect(() => tableSpot(surface), surface).not.toThrow();
    expect(() => finishOf('unheard of')).toThrow(/finish/);
  });

  it('points each surface at its own pixel of the table', () => {
    const { data, width } = finishTable();
    const at = Math.floor(tableSpot('water') * width) * 4;
    expect(data[at + 1] / 255).toBeCloseTo(finishes.finishes.water[0], 2);
    expect(data[at + 2]).toBe(0);
  });

  it('makes the glass in the atlas smooth and leaves the rest to the model', () => {
    const { data, width, height } = atlasFinish();
    const roughness = (x: number, y: number) => data[((height - 1 - y) * width + x) * 4 + 1];
    expect(roughness(23, 8)).toBeLessThan(80);
    expect(roughness(16, 8)).toBe(255);
  });

  it('averages the zones of a person', () => {
    // Left half cloth, right half steel, four pixels to one.
    const zones = new Uint8ClampedArray(4 * 2 * 4);
    for (let i = 0; i < 8; i++) zones[i * 4] = i % 4 < 2 ? 0 : 1;
    const picture = { width: 4, height: 2, color: zones, zones };
    const { data, width, height } = zoneFinish(picture, ['suit', 'steel'], 2);
    expect([width, height]).toEqual([2, 1]);
    expect(data[1] / 255).toBeCloseTo(finishes.finishes.cloth[0], 2);
    expect(data[5] / 255).toBeCloseTo(finishes.finishes.steel[0], 2);
    expect(data[6]).toBeGreaterThan(data[2]);
  });
});

describe('surroundings', () => {
  it('sees walls left and right, sky above and a glow where the sun is', () => {
    const look = (x: number, y: number, z: number) => {
      const out = [0, 0, 0];
      const d = new Vector3(x, y, z).normalize();
      radiance(DAY, d.x, d.y, d.z, out);
      return out;
    };
    expect(look(1, 0.2, 0)[0]).toBeCloseTo(0.4);
    expect(look(0, -1, 0)[0]).toBeCloseTo(0.2);
    expect(look(0, 1, -0.2)[2]).toBeGreaterThan(0.6);
    expect(look(0, 0.8, 0.6)[0]).toBeGreaterThan(look(0, 0.8, -0.6)[0] + 0.5);
  });

  it('blurs step by step without getting brighter or darker', () => {
    const { levels, light } = photograph(DAY);
    expect(levels.map((l) => Math.sqrt(l[0].length / 4))).toEqual([64, 32, 16, 8, 4, 2, 1]);
    const reds = levels.map((cube) => cube.flatMap((face) => [...face].filter((_, i) => i % 4 === 0)));
    for (const level of reds) expect(level.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
    const mean = reds.map((level) => level.reduce((sum, v) => sum + v, 0) / level.length);
    for (const m of mean) expect(Math.abs(m / mean[0] - 1)).toBeLessThan(0.12);
    const spread = reds.map((level) => Math.max(...level) - Math.min(...level));
    for (let i = 1; i < 5; i++) expect(spread[i]).toBeLessThanOrEqual(spread[i - 1] + 1e-6);
    // More blue from the sky than from the ground.
    expect(light.y.z).toBeGreaterThan(0);
  });

  it('keeps the six faces in the order of the graphics card', () => {
    const middle = [0, 1, 2, 3, 4, 5].map((f) => towards(f, 0, 0).map((v) => v + 0));
    expect(middle).toEqual([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
  });
});

it('fits its softer shadows into the installed version of Babylon', () => {
  expect(installSoftShadows()).toBe(true);
  expect(installSoftShadows()).toBe(true);
});

describe('a level', () => {
  it('is built of surfaces that know what they are made of', async () => {
    const { game } = await createGame({ seed: 5, district: 1 });
    for (const mesh of [game.level.mesh, ...game.level.scenery, game.player.look.view.skin]) {
      expect(mesh.material?.getClassName(), mesh.name).toBe('PBRMaterial');
    }
    const spots = new Set(game.level.mesh.getVerticesData(VertexBuffer.UV2Kind)?.filter((_, i) => i % 2 === 0));
    expect(spots.size).toBeGreaterThan(3);
  });

  it('gives a body that flashes less than full light for less than the full amount', async () => {
    const { game } = await createGame();
    const material = game.player.look.view.skin.material as PBRMaterial;
    game.player.look.view.setTint(new Color3(1, 1, 1), 0.5);
    expect(material.emissiveColor.r).toBeGreaterThan(0.1);
    expect(material.emissiveColor.r).toBeLessThan(0.3);
    game.player.look.view.setTint(Color3.Black(), 0);
    expect(material.emissiveColor.r).toBe(0);
  });
});

it.skipIf(!castPack)('has a finish for every zone of the people', () => {
  for (const [skin, zones] of Object.entries(castPack?.zones ?? {})) {
    for (const zone of Object.keys(zones)) expect(Object.keys(finishes.zones), skin).toContain(zone);
  }
});

describe('ambient occlusion', () => {
  it('reaches every solid material, also those made later, and can be taken away again', async () => {
    const { game } = await createGame({ seed: 5 });
    const { occlusion, scene } = game.materials;
    const on = (m: Material) => {
      const defines = { OCCLUDED: false };
      m.pluginManager?.getPlugin<Occluded>('Occluded')?.prepareDefines(defines);
      return defines.OCCLUDED;
    };
    const solid = () => scene.materials.filter((m) => m.getClassName() === 'PBRMaterial');
    expect(solid().length).toBeGreaterThan(5);
    expect(solid().some(on)).toBe(false);
    occlusion.texture = new Texture(null, scene);
    Occluded.refresh(scene);
    const late = game.materials.palette('late', 'crate');
    expect(solid()).toContain(late);
    expect(solid().every(on)).toBe(true);
    occlusion.texture = null;
    Occluded.refresh(scene);
    expect(solid().some(on)).toBe(false);
  });

  it('is left out where speed matters more', () => {
    expect(DETAIL.high.occlusion).not.toBeNull();
    expect(DETAIL.medium.occlusion).toBeNull();
    expect(DETAIL.low.occlusion).toBeNull();
  });

  // If Babylon renames one of these, the shader stops compiling, and only on a real graphics card.
  it('finds what it needs in the shader it adds itself to', () => {
    const shader = pbrPixelShader.shader + Object.values(ShaderStore.IncludesShadersStore).join('\n');
    for (const name of ['finalIrradiance*=', 'vec3 finalRadianceScaled=', 'float NdotV=', 'vec3 surfaceAlbedo=', 'float roughness=']) {
      expect(shader).toContain(name);
    }
    expect(pbrPixelShader.shader).toContain('#define CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION');
    expect(pbrPixelShader.shader).toContain('#define CUSTOM_FRAGMENT_DEFINITIONS');
  });
});

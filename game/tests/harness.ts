import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import HavokPhysics from '@babylonjs/havok';
import { Cast } from '../src/assets/Cast';
import { Pack } from '../src/assets/Pack';
import manifest from '../src/assets/pack.json';
import { Tuning } from '../src/core/tuning';
import { LOOKS } from '../src/data';
import type { Profile } from '../src/run/Profile';
import { Game } from '../src/Game';
import type { ButtonAction } from '../src/input/bindings';
import { InputManager, type DeviceSample, type InputDevice } from '../src/input/InputManager';
import type { LevelDef } from '../src/world/LevelDef';
import plaza from './fixtures/plaza.json';

/** A scripted player: set fields, then step the game. */
export class FakeDevice implements InputDevice {
  id: InputDevice['id'] = 'keyboardMouse';
  held = new Set<ButtonAction>();
  move = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  active = false;

  sample(): DeviceSample {
    return { held: new Set(this.held), move: { ...this.move }, look: { ...this.look }, active: this.active };
  }

  clear(): void {
    this.held.clear();
  }
}

const buffer = (data: Buffer) => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
const wasmBinary = buffer(
  readFileSync(createRequire(import.meta.url).resolve('@babylonjs/havok/lib/esm/HavokPhysics.wasm')),
);
export const pack = new Pack(manifest, buffer(readFileSync(new URL('../src/assets/pack.bin', import.meta.url))));

/** The people `npm run characters` fetches. They are not in the repository, so they may be missing. */
export const castPack = (() => {
  const manifestFile = new URL('../src/cast/cast.json', import.meta.url);
  if (!existsSync(manifestFile)) return null;
  const bin = readFileSync(new URL('../src/cast/cast.bin', import.meta.url));
  return new Pack(JSON.parse(readFileSync(manifestFile, 'utf8')), buffer(bin));
})();
/** `CAST=1 npm test` plays every test with them. */
const useCast = Boolean(process.env.CAST);
if (useCast && !castPack) throw new Error('CAST is set, but there is no src/cast: run npm run characters first');

/** Milestone 1's plaza: one closed room with pillars, ramps and a car. */
export const HALF_SIZE = plaza.halfSize;
export const ROOM: LevelDef = {
  bounds: { minX: -HALF_SIZE, maxX: HALF_SIZE, minZ: -HALF_SIZE, maxZ: HALF_SIZE },
  wallHeight: plaza.wallHeight,
  showWalls: true,
  ceiling: plaza.ceiling,
  playerStart: plaza.playerStart,
  boxes: plaza.boxes,
  ramps: plaza.ramps,
  props: plaza.props,
  decor: [],
  posts: [],
  paint: [],
};

export interface HarnessOptions {
  populate?: boolean;
  /** Play the real district with this layout instead of the test room. */
  seed?: number;
  room?: Partial<LevelDef>;
  cast?: Cast;
  /** With progress come the scenes before a run and the lab after it. */
  profile?: Profile;
  guided?: boolean;
  /** Ask for a power tree at the start of each day, as the game itself does. */
  choice?: boolean;
  /** Start here, with the powers that go with it. */
  district?: number;
}

export async function createGame({ populate = false, seed, room, cast, profile, district, guided, choice }: HarnessOptions = {}) {
  const havok = await HavokPhysics({ wasmBinary });
  const scene = new Scene(new NullEngine());
  const device = new FakeDevice();
  const tuning = new Tuning();
  if (useCast && castPack) cast ??= new Cast(castPack, LOOKS);
  const options = seed === undefined ? { pack, cast, profile, choice, room: { ...ROOM, ...room } } : { pack, cast, seed, profile, guided, choice };
  const game = new Game(scene, havok, new InputManager([device]), tuning, options);
  if (populate || seed !== undefined) game.start();
  if (district) {
    game.setTier(district + 1);
    game.travel(district);
  }
  const run = (seconds: number, each?: () => void, dt = 1 / 60) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      each?.();
      game.frame(dt);
    }
  };
  return { game, device, tuning, run };
}

export type TestGame = Awaited<ReturnType<typeof createGame>>;

/** Turn the view so the reticle sits on a point. */
export function aimAt(game: Game, p: Vector3): void {
  for (let i = 0; i < 8; i++) {
    const d = p.subtract(game.camera.position);
    game.camera.yaw = Math.atan2(d.x, d.z);
    game.camera.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    game.camera.look(0, 0, 0);
    game.camera.update(1, game.player, game.tuning.get('cameraDistance'));
  }
}

/** Make Math.random repeat itself, so that a run that goes wrong can be played again. */
export function seedRandom(seed: number): void {
  let a = seed;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

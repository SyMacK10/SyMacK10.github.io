import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import HavokPhysics from '@babylonjs/havok';
import { Tuning } from '../src/core/tuning';
import { Game } from '../src/Game';
import type { ButtonAction } from '../src/input/bindings';
import { InputManager, type DeviceSample, type InputDevice } from '../src/input/InputManager';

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

const wasm = readFileSync(createRequire(import.meta.url).resolve('@babylonjs/havok/lib/esm/HavokPhysics.wasm'));
const wasmBinary = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer;

export async function createGame(populate = false) {
  const havok = await HavokPhysics({ wasmBinary });
  const scene = new Scene(new NullEngine());
  const device = new FakeDevice();
  const tuning = new Tuning();
  const game = new Game(scene, havok, new InputManager([device]), tuning);
  if (populate) game.start();
  const run = (seconds: number, each?: () => void, dt = 1 / 60) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      each?.();
      game.frame(dt);
    }
  };
  return { game, device, tuning, run };
}

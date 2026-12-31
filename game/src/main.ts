import './ui/style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import atlasUrl from './assets/atlas.png?url';
import { Pack } from './assets/Pack';
import manifest from './assets/pack.json';
import packUrl from './assets/pack.bin?url';
import { Tuning } from './core/tuning';
import { Game } from './Game';
import { GamepadDevice } from './input/GamepadDevice';
import { InputManager } from './input/InputManager';
import { KeyboardMouseDevice } from './input/KeyboardMouseDevice';
import { PointerLock } from './input/PointerLock';
import { setupRendering } from './render/setupRendering';
import { DebugPanel } from './ui/DebugPanel';
import { Hud } from './ui/Hud';

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

async function loadPack(): Promise<Pack> {
  const response = await fetch(packUrl);
  if (!response.ok) throw new Error(`models did not load (${response.status})`);
  return new Pack(manifest, await response.arrayBuffer());
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud');
  if (!canvas || !hudRoot) throw new Error('Page is missing #game or #hud');

  const engine = new Engine(canvas, true, { stencil: false, powerPreference: 'high-performance' });
  // Sharp on high-density screens without paying for every last pixel.
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
  const [havok, pack] = await Promise.all([HavokPhysics({ locateFile: () => havokWasmUrl }), loadPack()]);
  const scene = new Scene(engine);

  const tuning = new Tuning(safeStorage());
  const gamepad = new GamepadDevice(() => tuning.get('stickSensitivity'));
  const input = new InputManager([new KeyboardMouseDevice(canvas), gamepad]);
  const game = new Game(scene, havok, input, tuning, { pack });
  setupRendering(game, atlasUrl);
  game.start();

  const hud = new Hud(hudRoot, game, () => engine.getFps());
  const panel = new DebugPanel(hudRoot, game, tuning);
  const lock = new PointerLock(canvas);

  const setPaused = (paused: boolean) => {
    if (paused !== game.paused) game.setPaused(paused);
    panel.root.hidden = !paused;
    if (paused) lock.release();
    else if (input.device === 'keyboardMouse') lock.request();
  };
  setPaused(true);

  game.onPauseAction = () => {
    if (game.paused && lock.justLost) return;
    setPaused(!game.paused);
  };
  lock.onLost = () => setPaused(true);
  gamepad.onDisconnect = () => {
    if (input.device === 'gamepad') setPaused(true);
  };
  window.addEventListener('blur', () => setPaused(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPaused(true);
  });
  hud.pauseNotice.addEventListener('mousedown', () => {
    input.device = 'keyboardMouse';
    setPaused(false);
  });
  // Covers a refused lock after Esc: the next click in play takes it.
  canvas.addEventListener('mousedown', () => {
    if (!game.paused) lock.request();
  });
  window.addEventListener('resize', () => engine.resize());

  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime() / 1000;
    game.frame(dt);
    hud.update(dt);
    scene.render();
  });

  if (import.meta.env.DEV) Object.assign(window, { game });
}

main().catch((error: unknown) => {
  console.error(error);
  const message = document.createElement('div');
  message.id = 'fatal';
  message.textContent = `The game could not start: ${error instanceof Error ? error.message : String(error)}`;
  document.body.append(message);
});

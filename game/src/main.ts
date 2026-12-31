import './ui/style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import atlasUrl from './assets/atlas.png?url';
import { Cast, type LookChange } from './assets/Cast';
import { Pack, type PackManifest } from './assets/Pack';
import manifest from './assets/pack.json';
import packUrl from './assets/pack.bin?url';
import { Tuning } from './core/tuning';
import { LOOKS } from './data';
import { Game } from './Game';
import { Profile } from './run/Profile';
import { GamepadDevice } from './input/GamepadDevice';
import { InputManager } from './input/InputManager';
import { KeyboardMouseDevice } from './input/KeyboardMouseDevice';
import { PointerLock } from './input/PointerLock';
import { dressCast, loadPictures } from './render/dressCast';
import { setupRendering } from './render/setupRendering';
import { DebugPanel } from './ui/DebugPanel';
import { HeroPanel } from './ui/HeroPanel';
import { Hud } from './ui/Hud';

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

async function loadPack(contents: PackManifest, url: string): Promise<Pack> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`models did not load (${response.status})`);
  return new Pack(contents, await response.arrayBuffer());
}

/** Written by `npm run characters`. A fresh copy of the code has none, and makes do with the people in `assets`. */
const castFiles = import.meta.glob<string>('./cast/*.{bin,webp,png}', { query: '?url', import: 'default', eager: true });
const castManifest = import.meta.glob<PackManifest>('./cast/cast.json', { import: 'default' })['./cast/cast.json'];

async function loadCast() {
  if (!castManifest) return null;
  const contents = await castManifest();
  const urls = Object.keys(contents.zones ?? {}).map((skin) => [
    skin,
    { color: castFiles[`./cast/${skin}.webp`], zones: castFiles[`./cast/${skin}-zones.png`] },
  ]);
  const [people, pictures] = await Promise.all([
    loadPack(contents, castFiles['./cast/cast.bin']),
    loadPictures(Object.fromEntries(urls)),
  ]);
  return { cast: new Cast(people, LOOKS), pictures };
}

const HERO_KEY = 'grab-and-launch.hero';

/** The hero's look is kept between visits. */
function restoreHero(cast: Cast, store: Storage | undefined): void {
  try {
    const saved = JSON.parse(store?.getItem(HERO_KEY) ?? 'null') as LookChange | null;
    if (saved) cast.change('hero', saved);
  } catch {
    // Unreadable storage: keep the look in the data file.
  }
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud');
  if (!canvas || !hudRoot) throw new Error('Page is missing #game or #hud');

  const engine = new Engine(canvas, true, { stencil: false, powerPreference: 'high-performance' });
  // Sharp on high-density screens without paying for every last pixel.
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
  const [havok, pack, people] = await Promise.all([
    HavokPhysics({ locateFile: () => havokWasmUrl }),
    loadPack(manifest, packUrl),
    loadCast(),
  ]);
  const scene = new Scene(engine);

  const store = safeStorage();
  if (people) restoreHero(people.cast, store);
  const tuning = new Tuning(store);
  const gamepad = new GamepadDevice(() => tuning.get('stickSensitivity'));
  const input = new InputManager([new KeyboardMouseDevice(canvas), gamepad]);
  const game = new Game(scene, havok, input, tuning, { pack, cast: people?.cast, profile: new Profile(store) });
  setupRendering(game, atlasUrl);
  if (people) dressCast(people.cast, game.materials, people.pictures);
  game.start();

  const hud = new Hud(hudRoot, game, () => engine.getFps());
  const panel = new DebugPanel(hudRoot, game, tuning);
  if (people) {
    const { cast } = people;
    panel.root.append(
      new HeroPanel(cast, (look) => {
        try {
          store?.setItem(HERO_KEY, JSON.stringify(look));
        } catch {
          // Storage full or blocked: the look lasts for this visit.
        }
      }).root,
    );
  }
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

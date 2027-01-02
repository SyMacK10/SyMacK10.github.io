import './ui/style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import atlasUrl from './assets/atlas.png?url';
import { benchmark, type Options } from './bench/benchmark';
import { repeatably } from './bench/views';
import { startAudio } from './audio/start';
import { FIRST, PLACES } from './city/places';
import { Cast } from './assets/Cast';
import { Pack, type PackManifest } from './assets/Pack';
import manifest from './assets/pack.json';
import { bytes } from './core/bytes';
import { seeded } from './core/random';
import { Settings } from './core/settings';
import { Tuning } from './core/tuning';
import { LOOKS } from './data';
import { setupRumble } from './feel/Rumble';
import { Game } from './Game';
import { Profile } from './run/Profile';
import { GamepadDevice } from './input/GamepadDevice';
import { InputManager } from './input/InputManager';
import { KeyboardMouseDevice } from './input/KeyboardMouseDevice';
import { PointerLock } from './input/PointerLock';
import { Wardrobe } from './render/dressCast';
import { AutoQuality, DETAIL, without, type Effect } from './render/quality';
import { setupRendering } from './render/setupRendering';
import { BenchmarkPanel } from './ui/BenchmarkPanel';
import { Creator } from './ui/Creator';
import { DebugPanel } from './ui/DebugPanel';
import { Hud } from './ui/Hud';
import { Menu } from './ui/Menu';
import { creditsPage, pausePage, settingsPage, titlePage, type Actions } from './ui/pages';
import { Stage } from './ui/Stage';

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Written by `npm run characters`. A fresh copy of the code has none, and makes do with the people in `assets`.
 * Some hosts let a page fetch files, but not pictures written into the code: even the smallest stays a file.
 */
const castFiles = import.meta.glob<string>('./cast/*.{webp,png}', { query: '?url&no-inline', import: 'default', eager: true });
/** Models travel inside a script: some hosts serve files of an unknown type only as downloads. */
const castBin = import.meta.glob<string>('./cast/cast.bin', { query: '?url&inline', import: 'default' })['./cast/cast.bin'];
const castManifest = import.meta.glob<PackManifest>('./cast/cast.json', { import: 'default' })['./cast/cast.json'];

async function loadCast() {
  if (!castManifest || !castBin) return null;
  const [contents, bin] = await Promise.all([castManifest(), castBin()]);
  const urls = Object.keys(contents.zones ?? {}).map((skin) => [
    skin,
    { color: castFiles[`./cast/${skin}.webp`], zones: castFiles[`./cast/${skin}-zones.png`] },
  ]);
  const pack = new Pack(contents, bytes(bin));
  /** Everyone as they come, before anybody dresses up. */
  const dress = () => {
    const cast = new Cast(pack, LOOKS);
    return { cast, wardrobe: new Wardrobe(cast, Object.fromEntries(urls)) };
  };
  return { ...dress(), dress };
}

const loadHavok = () => HavokPhysics({ locateFile: () => havokWasmUrl });

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud');
  if (!canvas || !hudRoot) throw new Error('Page is missing #game or #hud');

  const store = safeStorage();
  const settings = new Settings(store);
  const engine = new Engine(canvas, true, { stencil: false, powerPreference: 'high-performance' });
  const [havok, pack, people] = await Promise.all([
    loadHavok(),
    import('./assets/pack.bin?url&inline').then((bin) => new Pack(manifest, bytes(bin.default))),
    loadCast(),
  ]);
  const scene = new Scene(engine);

  const tuning = new Tuning(store);
  const gamepad = new GamepadDevice(() => tuning.get('stickSensitivity'));
  const mouse = new KeyboardMouseDevice(canvas, () => settings.get('mouse'));
  const input = new InputManager([mouse, gamepad]);
  const game = new Game(scene, havok, input, tuning, { pack, cast: people?.cast, profile: new Profile(store), guided: true, choice: true });
  const stage = new Stage(game);
  const creator = people && new Creator(people.cast, people.wardrobe, stage, store);
  await people?.wardrobe.fetchAll();
  const rendering = setupRendering(game, atlasUrl);
  people?.wardrobe.hang(game.materials);
  game.start();

  setupRumble(game, (slow, fast, seconds) => {
    if (settings.get('vibration') && input.device === 'gamepad') gamepad.rumble(slow, fast, seconds);
  });
  const audio = startAudio(game, settings);
  const auto = new AutoQuality();
  const switchedOff = new Set<Effect>();
  const applyQuality = () => {
    const wanted = settings.get('quality');
    const detail = without(DETAIL[wanted === 'auto' ? auto.level : wanted], switchedOff);
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, detail.sharpness));
    rendering.setDetail(detail);
  };
  settings.watch(() => {
    input.invertY = settings.get('invertY');
    game.camera.shake = settings.get('shake');
    game.camera.camera.fov = (settings.get('fov') * Math.PI) / 180;
    applyQuality();
  });

  const hud = new Hud(hudRoot, game, () => (settings.get('fps') ? engine.getFps() : null));
  const menu = new Menu(hudRoot);
  const speed = new BenchmarkPanel(hudRoot, (options) => measure(options));
  const debug = new DebugPanel(
    hudRoot,
    game,
    tuning,
    (effect, on) => {
      if (on) switchedOff.delete(effect);
      else switchedOff.add(effect);
      applyQuality();
    },
    () => {
      pause();
      void speed.start();
    },
  );
  debug.root.hidden = !new URLSearchParams(location.search).has('debug');
  const lock = new PointerLock(canvas);

  const play = () => {
    // The very first time, there is someone to become first.
    if (creator && !creator.made) {
      openCreator(play);
      return;
    }
    enter();
  };
  const enter = () => {
    menu.close();
    stage.leave();
    game.setPaused(false);
    if (input.device === 'keyboardMouse') lock.request();
  };
  /** Builds a place behind a page, and goes there once all of it has been drawn. */
  const wait = (name: string, build: () => void) => {
    menu.open('wait', (page) => page.title(name, 'One moment.'));
    // Let the page show first.
    setTimeout(() => {
      build();
      whenRehearsed = enter;
    }, 60);
  };
  const openCreator = (after: () => void) => {
    menu.open('character', (page) => creator?.build(page, () => menu.refresh(), after));
    void creator?.prepare().catch(() => undefined);
  };
  const actions: Actions = {
    play,
    character: creator && (() => openCreator(() => menu.back())),
    downtown: () => wait(PLACES[FIRST].name, () => game.visit(PLACES[FIRST].layOut())),
    leave: () => {
      game.visit(null);
      menu.close();
      title();
    },
    settings: () => menu.open('settings', (page) => settingsPage(page, settings, tuning, actions)),
    credits: () => menu.open('credits', (page) => creditsPage(page, actions)),
    back: () => menu.back(),
    erase: () => {
      game.profile.erase();
      game.visit(null);
      game.reset();
      menu.close();
      title();
    },
    giveUp: () => {
      game.day?.giveUp();
      play();
    },
    sure: (question, text, yes, act) =>
      menu.open('sure', (page) => {
        page.title(question, text);
        page.button('Go back', () => menu.back(), true);
        page.button(yes, act);
      }),
  };
  const title = () => menu.open('title', (page) => titlePage(page, game, actions));
  const pause = () => {
    if (game.paused) return;
    game.setPaused(true);
    lock.release();
    menu.open('pause', (page) => pausePage(page, game, actions));
  };
  const back = () => {
    if (menu.page === 'character') {
      creator?.keep();
      stage.leave();
    }
    if (!menu.back() && menu.page === 'pause') play();
  };
  menu.onPage = (name) => {
    hudRoot.dataset.menu = name ?? '';
    if (name !== 'character') stage.leave();
  };
  document.querySelector('#loading')?.remove();
  menu.onSound = (what) => audio.play(what);
  game.setPaused(true);
  title();

  game.onTravel = wait;
  game.onPauseAction = () => {
    if (!game.paused) pause();
    else if (!lock.justLost) back();
  };
  game.onPaused = (dt) => {
    if (menu.update(dt, input)) back();
    if (input.device === 'gamepad') stage.spin(-input.look.x);
  };
  lock.onLost = pause;
  gamepad.onDisconnect = () => {
    if (input.device === 'gamepad') pause();
  };
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote' && !speed.open) debug.root.hidden = !debug.root.hidden;
  });
  menu.root.addEventListener('pointermove', (e) => {
    if (menu.page === 'character' && e.buttons & 1 && e.target === menu.root) stage.spin(-e.movementX * 0.01);
  });
  // Covers a refused lock after Esc: the next click in play takes it.
  canvas.addEventListener('mousedown', () => {
    if (!game.paused) lock.request();
  });
  let measuring = false;
  window.addEventListener('resize', () => {
    if (!measuring) engine.resize();
  });

  /** Waits for a place to be ready to be looked at. */
  let whenRehearsed: (() => void) | null = null;
  const frame = () => {
    const ms = engine.getDeltaTime();
    const dt = ms / 1000;
    game.frame(dt);
    if (menu.page === 'character') stage.mirror(dt);
    else if (menu.has('title')) stage.street(dt);
    hud.update(dt);
    audio.update(dt);
    if (rendering.rehearse() && whenRehearsed) {
      whenRehearsed();
      whenRehearsed = null;
    }
    scene.render();
    if (!game.paused && settings.get('quality') === 'auto' && auto.frame(ms)) applyQuality();
  };
  engine.runRenderLoop(frame);

  /** In a world of its own, so that the player's stays as it is. */
  const measure = async (options: Options) => {
    engine.stopRenderLoop(frame);
    measuring = true;
    const other = new Scene(engine);
    try {
      const dressed = people?.dress();
      // The physics engine has to be as good as new as well, or nothing would repeat itself.
      const [engineOfItsOwn] = await Promise.all([loadHavok(), dressed?.wardrobe.fetchAll()]);
      const [world, drawn] = repeatably(seeded(1), () => {
        const world = new Game(other, engineOfItsOwn, new InputManager([]), new Tuning(), { pack, cast: dressed?.cast, seed: 1 });
        return [world, setupRendering(world, atlasUrl)] as const;
      });
      dressed?.wardrobe.hang(world.materials);
      return await benchmark(world, drawn, options);
    } finally {
      other.dispose();
      measuring = false;
      engine.resize();
      // Whatever was pressed in the meantime was not meant for the game.
      game.setPaused(true);
      engine.runRenderLoop(frame);
    }
  };

  if (import.meta.env.DEV) Object.assign(window, { game, people, menu, settings, measure, rendering });
}

main().catch((error: unknown) => {
  console.error(error);
  document.querySelector('#loading')?.remove();
  const message = document.createElement('div');
  message.id = 'fatal';
  message.textContent = `The game could not start: ${error instanceof Error ? error.message : String(error)}`;
  document.body.append(message);
});

import { SOUNDS } from '../data';
import { bytes } from '../core/bytes';
import type { Settings } from '../core/settings';
import type { Game } from '../Game';
import { Mixer } from './Mixer';
import { Music } from './Music';
import { Soundtrack } from './Soundtrack';

// Inside the script itself, so that sound works wherever the page is hosted.
const files = import.meta.glob<string>('./files/*.mp3', { query: '?inline', import: 'default' });

export interface Audio {
  update(dt: number): void;
  play(name: string): void;
}

/** Browsers only allow sound after the first press; until then the context waits, and nothing is lost but silence. */
export function startAudio(game: Game, settings: Settings): Audio {
  if (typeof AudioContext === 'undefined') return { update: () => undefined, play: () => undefined };
  const context = new AudioContext({ latencyHint: 'interactive' });
  const mixer = new Mixer(context, SOUNDS);
  const track = new Soundtrack(game, mixer, new Music(context, mixer.music));
  settings.watch(() => mixer.setVolumes(settings.get('master'), settings.get('music'), settings.get('effects')));
  for (const [path, load] of Object.entries(files)) {
    const name = path.slice('./files/'.length, -'.mp3'.length);
    load()
      .then((url) => context.decodeAudioData(bytes(url)))
      .then((buffer) => mixer.add(name, buffer))
      .catch((error: unknown) => console.warn(`sound ${name} is missing`, error));
  }
  const wake = () => {
    if (context.state !== 'running' && !document.hidden) void context.resume();
  };
  for (const event of ['pointerdown', 'keydown', 'gamepadconnected']) window.addEventListener(event, wake);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void context.suspend();
    else wake();
  });
  return {
    update(dt) {
      if (context.state === 'running') track.update(dt);
    },
    play: (name) => mixer.play(name),
  };
}

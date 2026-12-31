import { SOUNDS } from '../data';
import { bytes } from '../core/bytes';
import type { Settings } from '../core/settings';
import type { Game } from '../Game';
import { Mixer } from './Mixer';
import { Music } from './Music';
import { Soundtrack } from './Soundtrack';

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
  const load = async () => {
    const { FILES } = await import('./files');
    for (const { name, url } of FILES) {
      context
        .decodeAudioData(bytes(url))
        .then((buffer) => mixer.add(name, buffer))
        .catch((error: unknown) => console.warn(`sound ${name} is missing`, error));
    }
  };
  load().catch((error: unknown) => console.warn('no sound', error));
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

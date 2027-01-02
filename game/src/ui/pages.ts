import { QUALITIES, SETTING_RANGES, type Quality, type Settings } from '../core/settings';
import { TUNING_DEFS, type Tuning, type TuningKey } from '../core/tuning';
import type { Game } from '../Game';
import { CONTROLS } from '../input/bindings';
import type { Page } from './Menu';

const QUALITY_NAMES: Record<Quality, string> = { auto: 'Automatic', high: 'High', medium: 'Medium', low: 'Low' };

const times = (v: number) => `${v.toFixed(2).replace(/0$/, '')}×`;

export interface Actions {
  play(): void;
  character: (() => void) | null;
  /** To the crossing downtown, which is not part of a day yet, and back from there. */
  downtown(): void;
  leave(): void;
  settings(): void;
  credits(): void;
  back(): void;
  erase(): void;
  giveUp(): void;
  /** Ask before something that cannot be undone. */
  sure(question: string, text: string, yes: string, act: () => void): void;
}

export function titlePage(page: Page, game: Game, act: Actions): void {
  page.title('Grab and Launch', 'The Long Day');
  const { profile } = game;
  page.button(profile.runs > 0 ? 'Wake up' : 'Begin', act.play, true);
  if (act.character) page.button('Character', act.character);
  page.button('Downtown preview', act.downtown);
  page.button('Settings', act.settings);
  page.button('Credits', act.credits);
  const days = profile.runs === 1 ? '1 day' : `${profile.runs} days`;
  if (profile.runs > 0) page.text(`${days} so far, ${profile.escapes} escaped. ${profile.fragments} fragments.`, 'note');
  else page.text('Mouse and keyboard, or a controller.', 'note');
}

export function pausePage(page: Page, game: Game, act: Actions): void {
  page.title('Paused');
  page.button('Resume', act.play, true);
  if (act.character) page.button('Character', act.character);
  page.button('Settings', act.settings);
  if (game.run && !game.run.outcome && game.run.phase !== 'prologue') {
    page.button('Give up this day', () =>
      act.sure('Give up?', 'The day ends here. You keep the fragments you have gathered.', 'Give up', act.giveUp),
    );
  }
  if (game.life) page.button('Leave downtown', act.leave);
  const { device } = game.input;
  page.facts(CONTROLS.filter((c) => (c.tier ?? 1) <= game.tier).map((c) => [c.does, c.keys[device]]));
}

export function settingsPage(page: Page, settings: Settings, tuning: Tuning, act: Actions): void {
  page.title('Settings');
  const range = (label: string, key: keyof typeof SETTING_RANGES, show?: (v: number) => string) =>
    page.range(label, SETTING_RANGES[key], settings.get(key), (v) => settings.set(key, v), show);
  const tuned = (label: string, key: TuningKey, show?: (v: number) => string) => {
    const { min, max, step } = TUNING_DEFS[key];
    page.range(label, [min, max, step], tuning.get(key), (v) => tuning.set(key, v), show);
  };
  range('Volume', 'master');
  range('Music', 'music');
  range('Effects', 'effects');
  range('Mouse speed', 'mouse', times);
  tuned('Stick speed', 'stickSensitivity', times);
  tuned('Stick aim assist', 'aimAssist');
  page.toggle('Invert aim up/down', settings.get('invertY'), (v) => settings.set('invertY', v));
  page.toggle('Vibration', settings.get('vibration'), (v) => settings.set('vibration', v));
  range('Field of view', 'fov', (v) => `${v}°`);
  range('Camera shake', 'shake');
  page.choice('Graphics', QUALITIES.map((q) => [q, QUALITY_NAMES[q]] as const), settings.get('quality'), (v) => settings.set('quality', v));
  page.toggle('Frame counter', settings.get('fps'), (v) => settings.set('fps', v));
  page.button('Erase progress', () =>
    act.sure('Erase progress?', 'Fragments, upgrades and what you remember are lost. Your character and settings stay.', 'Erase', act.erase),
  );
  page.button('Back', act.back, true);
}

export function creditsPage(page: Page, act: Actions): void {
  page.title('Credits');
  page.facts([
    ['People', 'OpenGame Game Character Database'],
    ['Buildings, cars and props', 'Kay Lousberg (KayKit)'],
    ['Sounds', 'Kenney, OpenGameArt and Freesound contributors'],
    ['Engine', 'Babylon.js'],
    ['Physics', 'Havok'],
  ]);
  page.button('Back', act.back, true);
}

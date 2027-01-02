import { TUNING_DEFS, TUNING_KEYS, type Tuning } from '../core/tuning';
import { DISTRICTS, MODIFIERS, TREE_IDS } from '../data';
import type { Game } from '../Game';
import { EFFECT_IDS, EFFECTS, type Effect } from '../render/quality';

/** Tuning sliders, effect switches and load test. Shown while paused, when the mouse is free. */
export class DebugPanel {
  readonly root: HTMLElement;

  constructor(
    parent: HTMLElement,
    game: Game,
    tuning: Tuning,
    onEffect: (effect: Effect, on: boolean) => void,
    onMeasure: () => void,
  ) {
    this.root = document.createElement('aside');
    this.root.id = 'debug';
    parent.append(this.root);

    const refreshers = TUNING_KEYS.map((key) => {
      const def = TUNING_DEFS[key];
      const row = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = def.label;
      const value = document.createElement('output');
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.name = key;
      slider.min = String(def.min);
      slider.max = String(def.max);
      slider.step = String(def.step);
      const refresh = () => {
        slider.value = String(tuning.get(key));
        value.textContent = String(Number(tuning.get(key).toFixed(2)));
      };
      slider.addEventListener('input', () => {
        tuning.set(key, slider.valueAsNumber);
        refresh();
      });
      refresh();
      row.append(name, value, slider);
      this.root.append(row);
      return refresh;
    });

    for (const effect of EFFECT_IDS) {
      const row = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = EFFECTS[effect].name;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.name = effect;
      box.checked = true;
      box.addEventListener('change', () => {
        onEffect(effect, box.checked);
        box.blur();
      });
      row.append(name, box);
      this.root.append(row);
    }

    this.button('Measure speed', onMeasure);
    this.button('Reset sliders', () => {
      tuning.reset();
      for (const refresh of refreshers) refresh();
    });
    this.button('Spawn 20 enemies + 150 props', () => game.spawnStress(20, 150));
    this.button('Break the gate locks', () => game.day?.breakLocks());
    this.button('Random modifier', () => {
      const left = MODIFIERS.filter((m) => (m.tree === 'shared' || m.tree === game.tree) && !game.modifiers.list.includes(m));
      if (left.length > 0) game.modifiers.add(left[Math.floor(Math.random() * left.length)].id);
    });
    this.button('Heat to 100', () => game.day?.heat.add(100));
    this.button('Next power tree', () => game.setTree(TREE_IDS[(TREE_IDS.indexOf(game.tree) + 1) % TREE_IDS.length]));
    this.button('Next power tier', () => game.setTier(game.tier + 1));
    this.button('Skip to the next district', () => {
      const { run } = game;
      if (!run || run.district + 1 >= DISTRICTS.length || run.outcome) return;
      game.setTier(run.district + 2);
      game.travel(run.district + 1);
    });
    this.button('200 fragments', () => game.profile.earn(200));
    this.button('Erase progress', () => {
      game.profile.erase();
      game.reset();
    });
    this.button('New run', () => game.reset());
  }

  private button(text: string, onClick: () => void): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.addEventListener('click', () => {
      onClick();
      // Otherwise Space (jump) would press the button again.
      button.blur();
    });
    this.root.append(button);
  }
}

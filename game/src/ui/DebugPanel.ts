import { TUNING_DEFS, TUNING_KEYS, type Tuning } from '../core/tuning';
import { MODIFIERS } from '../data';
import type { Game } from '../Game';

/** Tuning sliders and load test. Shown while paused, when the mouse is free. */
export class DebugPanel {
  readonly root: HTMLElement;

  constructor(parent: HTMLElement, game: Game, tuning: Tuning) {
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

    this.button('Reset sliders', () => {
      tuning.reset();
      for (const refresh of refreshers) refresh();
    });
    this.button('Spawn 20 enemies + 150 props', () => game.spawnStress(20, 150));
    this.button('Break the gate locks', () => game.run?.breakLocks());
    this.button('Random modifier', () => {
      const left = MODIFIERS.filter((m) => !game.modifiers.list.includes(m));
      if (left.length > 0) game.modifiers.add(left[Math.floor(Math.random() * left.length)].id);
    });
    this.button('Heat to 100', () => game.run?.heat.add(100));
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

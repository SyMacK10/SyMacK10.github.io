import type { Game } from '../Game';
import { PROMPTS } from '../input/bindings';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, id: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.id = id;
  parent.append(node);
  return node;
}

/** Reticle, health, prompts, FPS and the pause notice. Reads game state; never changes it. */
export class Hud {
  readonly pauseNotice: HTMLDivElement;
  private readonly reticle: HTMLDivElement;
  private readonly healthFill: HTMLDivElement;
  private readonly fps: HTMLDivElement;
  private readonly prompts: HTMLDivElement;
  private readonly hurt: HTMLDivElement;
  private readonly wipe: HTMLDivElement;
  private readonly pauseText: HTMLDivElement;
  private lastHealth: number;
  private lastResets: number;
  private hurtAmount = 0;
  private fpsTimer = 0;
  private started = false;

  constructor(
    root: HTMLElement,
    private readonly game: Game,
    private readonly getFps: () => number,
  ) {
    this.hurt = el('div', 'hurt', root);
    this.wipe = el('div', 'wipe', root);
    this.reticle = el('div', 'reticle', root);
    const health = el('div', 'health', root);
    health.setAttribute('aria-label', 'Health');
    this.healthFill = el('div', 'health-fill', health);
    this.fps = el('div', 'fps', root);
    this.prompts = el('div', 'prompts', root);
    this.pauseNotice = el('div', 'pause', root);
    this.pauseText = el('div', 'pause-text', this.pauseNotice);
    this.lastHealth = game.player.health;
    this.lastResets = game.resets;
  }

  update(dt: number): void {
    const { game } = this;
    const { player, grab, input } = game;
    if (!game.paused) this.started = true;

    this.reticle.dataset.state = grab.held
      ? 'held'
      : grab.target
        ? grab.canLift(grab.target)
          ? 'ready'
          : 'heavy'
        : 'idle';
    this.healthFill.style.transform = `scaleX(${player.health / player.maxHealth})`;
    if (player.health < this.lastHealth) this.hurtAmount = 1;
    this.lastHealth = player.health;
    this.hurtAmount = Math.max(0, this.hurtAmount - dt * 2.5);
    this.hurt.style.opacity = String(this.hurtAmount);

    if (game.resets !== this.lastResets) {
      this.lastResets = game.resets;
      this.wipe.getAnimations().forEach((a) => a.cancel());
      this.wipe.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
    }

    this.fpsTimer -= dt;
    if (this.fpsTimer <= 0) {
      this.fpsTimer = 0.25;
      this.fps.textContent = `${Math.round(this.getFps())} FPS · ${game.entities.all.size} bodies`;
    }

    setText(this.prompts, PROMPTS[input.device]);
    this.pauseNotice.hidden = !game.paused;
    const resume = input.device === 'gamepad' ? 'Press Menu' : 'Click';
    setText(this.pauseText, this.started ? `Paused. ${resume} to resume` : 'Click, or press Menu on a controller, to play');
  }
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

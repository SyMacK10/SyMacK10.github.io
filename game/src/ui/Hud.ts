import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp, clamp01 } from '../core/math';
import { POWERS } from '../data';
import { Boss } from '../entities/Boss';
import type { Entity } from '../entities/Entity';
import { PULLS } from '../abilities/TearLoose';
import type { Game } from '../Game';
import { PROMPTS, SLOT_LABELS } from '../input/bindings';
import { RunScreens } from './RunScreens';
import { el, setText } from './dom';

const BANNER_TIME = 4.2;
const EDGE = 46;

/** Reticle, bars, objective, markers and the pause notice. Reads game state; never changes it. */
export class Hud {
  readonly pauseNotice: HTMLDivElement;
  private readonly screens: RunScreens;
  private readonly reticle: HTMLDivElement;
  private readonly healthFill: HTMLDivElement;
  private readonly heat: HTMLDivElement;
  private readonly heatFill: HTMLDivElement;
  private readonly heatText: HTMLDivElement;
  private readonly objective: HTMLDivElement;
  private readonly boss: HTMLDivElement;
  private readonly bossName: HTMLDivElement;
  private readonly bossFill: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly bannerTitle: HTMLDivElement;
  private readonly bannerText: HTMLDivElement;
  private readonly picks: HTMLDivElement;
  private readonly slots: { root: HTMLDivElement; key: HTMLDivElement; fill: HTMLDivElement }[];
  private readonly suppressed: HTMLDivElement;
  private readonly markers: HTMLDivElement[] = [];
  private readonly markerRoot: HTMLDivElement;
  private readonly fps: HTMLDivElement;
  private readonly prompts: HTMLDivElement;
  private readonly hurt: HTMLDivElement;
  private readonly wipe: HTMLDivElement;
  private readonly pauseText: HTMLDivElement;
  private lastHealth: number;
  private lastResets: number;
  private lastBanner = 0;
  private bannerTimer = 0;
  private hurtAmount = 0;
  private fpsTimer = 0;
  private started = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly game: Game,
    private readonly getFps: () => number,
  ) {
    this.hurt = el('div', 'hurt', root);
    this.wipe = el('div', 'wipe', root);
    this.markerRoot = el('div', 'markers', root);
    this.reticle = el('div', 'reticle', root);
    this.suppressed = el('div', 'suppressed', root);
    this.suppressed.textContent = 'Powers blocked: leave the field';

    const status = el('div', 'status', root);
    this.picks = el('div', 'picks', status);
    this.heat = el('div', 'heat', status);
    this.heatText = el('div', 'heat-text', this.heat);
    this.heatFill = el('div', 'heat-fill', el('div', 'heat-bar', this.heat));
    const health = el('div', 'health', status);
    health.setAttribute('aria-label', 'Health');
    this.healthFill = el('div', 'health-fill', health);

    const slots = el('div', 'slots', root);
    this.slots = POWERS.map(({ name }) => {
      const slot = document.createElement('div');
      const fill = document.createElement('i');
      const key = document.createElement('div');
      const label = document.createElement('div');
      label.textContent = name;
      slot.append(fill, key, label);
      slots.append(slot);
      return { root: slot, key, fill: fill as unknown as HTMLDivElement };
    });

    const top = el('div', 'top', root);
    this.objective = el('div', 'objective', top);
    this.boss = el('div', 'boss', top);
    this.bossName = el('div', 'boss-name', this.boss);
    this.bossFill = el('div', 'boss-fill', el('div', 'boss-bar', this.boss));
    this.banner = el('div', 'banner', root);
    this.bannerTitle = el('div', 'banner-title', this.banner);
    this.bannerText = el('div', 'banner-text', this.banner);

    this.fps = el('div', 'fps', root);
    this.prompts = el('div', 'prompts', root);
    this.screens = new RunScreens(root, game);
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
    this.suppressed.hidden = !game.suppressed;
    if (game.suppressed) this.reticle.dataset.state = 'heavy';
    this.slots.forEach(({ root, key, fill }, i) => {
      const ability = game.abilities.get(i);
      root.hidden = !ability;
      if (!ability) return;
      setText(key, SLOT_LABELS[input.device][i]);
      fill.style.transform = `scaleY(${ability.ready})`;
      root.dataset.state = game.suppressed ? 'blocked' : ability.active ? 'active' : ability.ready >= 1 ? 'ready' : 'waiting';
    });
    this.healthFill.style.transform = `scaleX(${player.health / player.maxHealth})`;
    this.healthFill.dataset.low = String(player.health / player.maxHealth < 0.35);
    if (player.health < this.lastHealth) this.hurtAmount = 1;
    this.lastHealth = player.health;
    if (!game.paused) this.hurtAmount = Math.max(0, this.hurtAmount - dt * 2.5);
    this.hurt.style.opacity = String(this.hurtAmount);

    if (game.resets !== this.lastResets) {
      this.lastResets = game.resets;
      this.lastBanner = 0;
      this.wipe.getAnimations().forEach((a) => a.cancel());
      this.wipe.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
    }
    this.updateRun(dt);
    this.updateMarkers();

    this.fpsTimer -= dt;
    if (this.fpsTimer <= 0) {
      this.fpsTimer = 0.25;
      this.fps.textContent = `${Math.round(this.getFps())} FPS · ${game.entities.all.size} bodies`;
    }

    const { base, tiers, end } = PROMPTS[input.device];
    setText(this.prompts, [base, ...tiers.slice(0, game.tier - 1), end].join(' · '));
    this.prompts.hidden = game.run !== null && game.run.phase !== 'play';
    this.root.dataset.phase = game.run?.phase ?? 'play';
    this.screens.update();
    this.pauseNotice.hidden = !game.paused;
    const resume = input.device === 'gamepad' ? 'Press Menu' : 'Click';
    setText(this.pauseText, this.started ? `Paused. ${resume} to resume` : 'Click, or press Menu on a controller, to play');
  }

  private updateRun(dt: number): void {
    const { run, modifiers } = this.game;
    this.heat.hidden = this.objective.hidden = !run;
    this.boss.hidden = !run?.boss || run.boss.disposed;
    if (!run) return;
    const heat = run.heat.value;
    this.heatFill.style.transform = `scaleX(${run.heat.share})`;
    this.heat.dataset.full = String(run.heat.full);
    setText(this.heatText, `Heat ${Math.floor(heat)}`);
    setText(this.objective, run.objective);
    this.objective.hidden = run.objective === '';
    setText(this.picks, modifiers.list.map((m) => m.name).join(' · '));

    const { boss } = run;
    if (boss) {
      setText(this.bossName, boss.info.name);
      // Once the Warden is down, the bar counts the pulls that are still needed.
      const left = boss instanceof Boss || !boss.broken ? boss.health / boss.maxHealth : 1 - boss.pulled / PULLS;
      this.bossFill.style.transform = `scaleX(${left})`;
      this.boss.dataset.open = String(boss.open);
    }

    if (run.banner.id !== this.lastBanner) {
      this.lastBanner = run.banner.id;
      this.bannerTimer = BANNER_TIME;
      this.bannerTitle.textContent = run.banner.title;
      this.bannerText.textContent = run.banner.text;
    }
    if (!this.game.paused && run.phase === 'play') this.bannerTimer -= dt;
    const visible = run.phase === 'play' && !run.settled;
    this.banner.style.opacity = visible ? String(clamp01(this.bannerTimer * 2)) : '0';
  }

  /** Rings on the locks, kept on screen when a lock is out of view; and on the way out once it is open. */
  private updateMarkers(): void {
    const { run } = this.game;
    const spots: Vector3[] = [];
    if (run && run.phase === 'play' && !run.outcome && run.gate) {
      const locks = run.gate.locks.filter((l: Entity) => l.alive);
      for (const lock of locks) spots.push(lock.position);
      if (locks.length === 0) spots.push(new Vector3(0, 2.4, run.gate.z));
    }
    while (this.markers.length < spots.length) {
      const node = document.createElement('div');
      this.markerRoot.append(node);
      this.markers.push(node);
    }
    this.markers.forEach((node, i) => {
      const spot = spots[i];
      node.hidden = !spot;
      if (spot) this.placeMarker(node, spot, run?.gate?.locksLeft === 0);
    });
  }

  private placeMarker(node: HTMLDivElement, spot: Vector3, exit: boolean): void {
    const { camera } = this.game.camera;
    const { clientWidth: w, clientHeight: h } = this.markerRoot;
    const p = Vector3.TransformCoordinates(spot, camera.getViewMatrix());
    const behind = p.z < 0.1;
    const c = Vector3.TransformCoordinates(behind ? new Vector3(p.x, p.y, 0.1) : p, camera.getProjectionMatrix());
    let x = (c.x * 0.5 + 0.5) * w;
    let y = (0.5 - c.y * 0.5) * h;
    const off = behind || x < EDGE || x > w - EDGE || y < EDGE || y > h - EDGE;
    if (behind) {
      x = p.x < 0 ? EDGE : w - EDGE;
      y = h / 2;
    }
    x = clamp(x, EDGE, w - EDGE);
    y = clamp(y, EDGE + 40, h - EDGE - 40);
    node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    node.dataset.off = String(off);
    node.dataset.exit = String(exit);
    setText(node, `${Math.round(Vector3.Distance(spot, this.game.player.position))} m`);
  }
}


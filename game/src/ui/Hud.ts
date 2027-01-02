import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp, clamp01 } from '../core/math';
import { TOP_TIER, TREES } from '../data';
import { Boss } from '../entities/Boss';
import { PULLS } from '../abilities/TearLoose';
import type { Game } from '../Game';
import { KEY_NAMES, SLOT_LABELS } from '../input/bindings';
import { hintText } from '../run/Coach';
import { CityMap } from './CityMap';
import { RunScreens } from './RunScreens';
import { el, setText } from './dom';

const BANNER_TIME = 4.2;
const EDGE = 46;

/** Reticle, bars, objective, hints and markers. Reads game state; never changes it. */
export class Hud {
  private readonly screens: RunScreens;
  private readonly map: CityMap;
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
  private readonly slots: { root: HTMLDivElement; key: HTMLDivElement; fill: HTMLDivElement; label: HTMLDivElement }[];
  private readonly element: HTMLDivElement;
  private readonly veil: HTMLDivElement;
  private readonly suppressed: HTMLDivElement;
  private readonly markers: HTMLDivElement[] = [];
  private readonly markerRoot: HTMLDivElement;
  private readonly fps: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly lock: HTMLDivElement;
  private readonly pointer: HTMLDivElement;
  private readonly hurt: HTMLDivElement;
  private readonly wipe: HTMLDivElement;
  private lastHealth: number;
  private lastResets: number;
  private lastBanner = 0;
  private bannerTimer = 0;
  private hurtAmount = 0;
  private fpsTimer = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly game: Game,
    /** Null while the counter is off. */
    private readonly getFps: () => number | null,
  ) {
    this.hurt = el('div', 'hurt', root);
    this.veil = el('div', 'veil', root);
    this.wipe = el('div', 'wipe', root);
    this.markerRoot = el('div', 'markers', root);
    this.pointer = el('div', 'pointer', root);
    this.lock = el('div', 'lock', root);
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
    this.slots = Array.from({ length: TOP_TIER }, () => {
      const slot = document.createElement('div');
      const fill = document.createElement('i');
      const key = document.createElement('div');
      const label = document.createElement('div');
      slot.append(fill, key, label);
      slots.append(slot);
      return { root: slot, key, label, fill: fill as unknown as HTMLDivElement };
    });
    this.element = el('div', 'element', slots);

    const top = el('div', 'top', root);
    this.objective = el('div', 'objective', top);
    this.boss = el('div', 'boss', top);
    this.bossName = el('div', 'boss-name', this.boss);
    this.bossFill = el('div', 'boss-fill', el('div', 'boss-bar', this.boss));
    this.banner = el('div', 'banner', root);
    this.bannerTitle = el('div', 'banner-title', this.banner);
    this.bannerText = el('div', 'banner-text', this.banner);

    this.map = new CityMap(root, game);
    this.fps = el('div', 'fps', root);
    this.screens = new RunScreens(root, game);
    this.hint = el('div', 'hint', root);
    this.lastHealth = game.player.health;
    this.lastResets = game.resets;
  }

  update(dt: number): void {
    const { game } = this;
    const { player, input, tree } = game;

    this.root.dataset.tree = tree;
    this.root.dataset.element = game.attunement.now;
    this.reticle.dataset.state = this.aim();
    this.suppressed.hidden = !game.suppressed;
    this.veil.dataset.on = game.stop.active ? 'stop' : game.tempo.active ? 'slow' : '';
    const { now, next, known } = game.attunement;
    this.element.hidden = tree !== 'elements' || known < 2;
    if (!this.element.hidden) setText(this.element, `${KEY_NAMES[input.device].turn}: ${next}`);
    this.slots.forEach(({ root, key, fill, label }, i) => {
      const ability = game.abilities.get(i);
      root.hidden = !ability;
      if (!ability) return;
      setText(key, SLOT_LABELS[input.device][i]);
      setText(label, tree === 'elements' && i === 0 ? `${now[0].toUpperCase()}${now.slice(1)} bolt` : TREES[tree].tiers[i].name);
      fill.style.transform = `scaleY(${ability.ready})`;
      root.dataset.state = game.suppressed && !ability.bare ? 'blocked' : ability.active ? 'active' : ability.ready >= 1 ? 'ready' : 'waiting';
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
    this.map.update();
    this.updateMarkers();

    this.fpsTimer -= dt;
    if (this.fpsTimer <= 0) {
      this.fpsTimer = 0.25;
      const fps = this.getFps();
      this.fps.hidden = fps === null;
      if (fps !== null) this.fps.textContent = `${Math.round(fps)} FPS · ${game.entities.all.size} bodies`;
    }

    this.root.dataset.phase = game.day?.phase ?? 'play';
    this.screens.update();
    this.updateHint();
  }

  /** What the power at hand makes of whatever is under the reticle. */
  private aim(): string {
    const { tree, grab, strike, suppressed } = this.game;
    if (tree === 'time') return strike.target ? 'ready' : 'idle';
    if (suppressed) return 'heavy';
    if (tree === 'elements') return 'element';
    if (grab.held) return 'held';
    if (!grab.target) return 'idle';
    return grab.canLift(grab.target) ? 'ready' : 'heavy';
  }

  private updateHint(): void {
    const { coach, input, lockOn, day: run } = this.game;
    const hint = run?.settled || (run && run.phase !== 'play' && run.phase !== 'prologue') ? null : (coach?.hint ?? null);
    this.hint.hidden = hint === null;
    if (hint) setText(this.hint, hintText(hint, KEY_NAMES[input.device]));
    const show = (node: HTMLElement, at: Vector3 | null) => {
      const spot = at && this.project(at);
      node.hidden = !spot || spot.off;
      if (spot && !spot.off) node.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`;
    };
    show(this.pointer, hint ? (coach?.point ?? null) : null);
    show(this.lock, lockOn.target && !lockOn.target.disposed ? lockOn.target.getBox().center : null);
  }

  private updateRun(dt: number): void {
    const { day: run, modifiers } = this.game;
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
      this.bannerTimer = run.banner.seconds ?? BANNER_TIME;
      this.bannerTitle.textContent = run.banner.title;
      this.bannerText.textContent = run.banner.text;
    }
    if (!this.game.paused && run.phase === 'play') this.bannerTimer -= dt;
    const visible = run.phase === 'play' && !run.settled;
    this.banner.style.opacity = visible ? String(clamp01(this.bannerTimer * 2)) : '0';
  }

  /** Rings on the locks, kept on screen when a lock is out of view; and on the way out once it is open. */
  private updateMarkers(): void {
    const { day } = this.game;
    const spots = day?.phase === 'play' ? day.marks : [];
    while (this.markers.length < spots.length) {
      const node = document.createElement('div');
      this.markerRoot.append(node);
      this.markers.push(node);
    }
    this.markers.forEach((node, i) => {
      const spot = spots[i];
      node.hidden = !spot;
      if (spot) this.placeMarker(node, spot.at, spot.exit);
    });
  }

  /** Where a point in the world is on screen; for one out of view, the nearest place at the edge. */
  private project(spot: Vector3): { x: number; y: number; off: boolean } {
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
    return { x: clamp(x, EDGE, w - EDGE), y: clamp(y, EDGE + 40, h - EDGE - 40), off };
  }

  private placeMarker(node: HTMLDivElement, spot: Vector3, exit: boolean): void {
    const { x, y, off } = this.project(spot);
    node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    node.dataset.off = String(off);
    node.dataset.exit = String(exit);
    setText(node, `${Math.round(Vector3.Distance(spot, this.game.player.position))} m`);
  }
}


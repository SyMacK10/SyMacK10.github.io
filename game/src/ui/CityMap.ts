import { clamp } from '../core/math';
import type { Escape, Known } from '../city/Escape';
import type { Game } from '../Game';
import { el } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
const SIGNS: Record<Known, string> = { unknown: '?', dead: '×', right: '✓' };
const WHAT: Record<Known, string> = { unknown: 'not tried yet', dead: 'dead end', right: 'the way out' };

function shape(name: string, attributes: Record<string, string | number>, parent: Element): SVGElement {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v));
  parent.append(node);
  return node;
}

/** The place from above: its streets, the four ways out and what is known of each. North is up. */
export class CityMap {
  private readonly root: HTMLDivElement;
  private shown: Escape | null = null;
  private marks: { set(known: Known): void }[] = [];
  private arrow: SVGElement | null = null;

  constructor(
    parent: HTMLElement,
    private readonly game: Game,
  ) {
    this.root = el('div', 'map', parent);
  }

  update(): void {
    const { escape, player, camera } = this.game;
    this.root.hidden = !escape;
    if (!escape) return;
    if (escape !== this.shown) this.draw(escape);
    escape.exits.forEach(({ way }, i) => this.marks[i].set(escape.known(way)));
    const { minX, maxX, minZ, maxZ } = this.game.level.def.bounds;
    const [x, z] = [clamp(player.position.x, minX + 5, maxX - 5), clamp(player.position.z, minZ + 5, maxZ - 5)];
    this.arrow?.setAttribute('transform', `translate(${x.toFixed(1)} ${(-z).toFixed(1)}) rotate(${((camera.yaw * 180) / Math.PI).toFixed(0)})`);
  }

  private draw(escape: Escape): void {
    this.shown = escape;
    const { bounds, city } = this.game.level.def;
    const [w, h] = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `${bounds.minX} ${-bounds.maxZ} ${w} ${h}`);
    svg.setAttribute('role', 'img');
    for (const [x0, z0, x1, z1] of city?.blocks ?? []) shape('rect', { x: x0, y: -z1, width: x1 - x0, height: z1 - z0, class: 'block' }, svg);
    const { rails = [], water = [] } = escape.where.map ?? {};
    for (const [x0, z0, x1, z1] of water) shape('rect', { x: x0, y: -z1, width: x1 - x0, height: z1 - z0, class: 'water' }, svg);
    for (const [x0, z0, x1, z1] of rails) shape('line', { x1: x0, x2: x1, y1: -z0, y2: -z1, class: 'rail' }, svg);
    this.marks = escape.exits.map(({ way }) => {
      const g = shape('g', { transform: `translate(${clamp(way.at[0], bounds.minX + 11, bounds.maxX - 11)} ${clamp(-way.at[1], 11 - bounds.maxZ, -bounds.minZ - 11)})` }, svg);
      shape('circle', { r: 10 }, g);
      const sign = shape('text', { y: 5.6 }, g);
      let last: Known | null = null;
      return {
        set(known: Known) {
          if (known === last) return;
          last = known;
          g.dataset.known = known;
          sign.textContent = SIGNS[known];
          svg.setAttribute('aria-label', `Map. ${escape.exits.map((e) => `${e.way.name}: ${WHAT[escape.known(e.way)]}`).join(', ')}`);
        },
      };
    });
    this.arrow = shape('path', { d: 'M0 -8 L6 7 L0 3.6 L-6 7 Z', class: 'you' }, svg);
    this.root.replaceChildren(svg);
  }
}

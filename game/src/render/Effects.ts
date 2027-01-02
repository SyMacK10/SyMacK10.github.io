import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { BlastColor } from '../core/events';
import type { Element } from '../combat/Ground';
import type { Game } from '../Game';
import { Afterimages } from './Afterimages';
import { GroundLook } from './GroundLook';

const MAX = 700;
const GRAVITY = 14;

const PALETTE = {
  gravity: [new Color3(0.68, 0.42, 1), new Color3(0.85, 0.7, 1), new Color3(0.45, 0.25, 0.95)],
  fire: [new Color3(1, 0.75, 0.2), new Color3(1, 0.42, 0.12), new Color3(0.35, 0.33, 0.35)],
  dust: [new Color3(0.82, 0.8, 0.77), new Color3(0.68, 0.67, 0.66)],
  time: [new Color3(0.38, 0.88, 1), new Color3(0.8, 0.97, 1), new Color3(0.2, 0.6, 0.95)],
  water: [new Color3(0.5, 0.74, 0.95), new Color3(0.82, 0.92, 1), new Color3(0.28, 0.5, 0.78)],
  storm: [new Color3(0.8, 0.9, 1), new Color3(1, 1, 1), new Color3(0.5, 0.62, 1)],
  spark: [new Color3(1, 0.92, 0.6), new Color3(1, 1, 1)],
  red: [new Color3(0.85, 0.2, 0.18), new Color3(0.95, 0.95, 0.97)],
} satisfies Record<string, Color3[]>;
type Tone = keyof typeof PALETTE;

const TONES: Record<Element, Tone> = { fire: 'fire', water: 'water', storm: 'storm' };

interface Shard {
  p: Vector3;
  v: Vector3;
  spin: Vector3;
  turn: Vector3;
  size: number;
  life: number;
  total: number;
  weight: number;
}

interface Burst {
  mesh: Mesh;
  time: number;
  radius: number;
  pull: boolean;
}

/** Chunky low-poly particles and blast spheres, driven by game events. Looks only: no effect on play. */
export class Effects {
  private readonly shards: Shard[] = [];
  private next = 0;
  private readonly mesh: Mesh;
  private readonly matrices = new Float32Array(MAX * 16);
  private readonly colors = new Float32Array(MAX * 4);
  private readonly bursts: Burst[] = [];
  private readonly spare: Record<BlastColor, Mesh[]> = { fire: [], gravity: [], dust: [], time: [], water: [], storm: [] };
  private readonly materials: Record<BlastColor, StandardMaterial>;
  private trail = 0;
  private readonly orb: Mesh;
  private readonly core: Mesh;
  private readonly ground: GroundLook;
  private readonly images: Afterimages;

  constructor(private readonly game: Game) {
    const { scene, events } = game;
    this.mesh = CreatePolyhedron('shards', { type: 0, size: 0.5 }, scene);
    const m = new StandardMaterial('shards-mat', scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    this.mesh.material = m;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('color', this.colors, 4, false);
    const blast = (name: BlastColor) => {
      const b = new StandardMaterial(`blast-${name}`, scene);
      b.disableLighting = true;
      b.emissiveColor = PALETTE[name][0];
      b.transparencyMode = Material.MATERIAL_ALPHABLEND;
      return b;
    };
    this.materials = { fire: blast('fire'), gravity: blast('gravity'), dust: blast('dust'), time: blast('time'), water: blast('water'), storm: blast('storm') };
    this.ground = new GroundLook(game);
    this.images = new Afterimages(game);

    // The singularity: a dark heart in a violet shell.
    const heart = new StandardMaterial('singularity', scene);
    heart.disableLighting = true;
    heart.emissiveColor = new Color3(0.07, 0.02, 0.16);
    this.core = CreatePolyhedron('singularity-core', { type: 2, size: 0.55 }, scene);
    this.core.material = heart;
    this.orb = CreateSphere('singularity-shell', { diameter: 2.6, segments: 6 }, scene);
    this.orb.material = this.materials.gravity;
    this.orb.visibility = 0.35;
    for (const mesh of [this.core, this.orb]) {
      mesh.isPickable = false;
      mesh.setEnabled(false);
    }

    events.on('impact', (e) => {
      if (e.speed < 9) return;
      const n = Math.min(14, 3 + e.impulse / 130);
      this.spray(e.point, e.thrown ? 'spark' : 'dust', n, 3 + e.speed * 0.14, 0.1);
    });
    events.on('blast', (e) => {
      this.burst(e.point, e.radius, e.color);
      this.spray(e.point, e.color, 26, e.color === 'gravity' ? 5 : 9, 0.24);
    });
    events.on('thud', (e) => this.spray(e.point, 'dust', 6 + e.strength * 22, 3 + e.strength * 5, 0.2, true));
    events.on('grab', (e) => this.spray(e.entity.center, 'gravity', 10, 2.5, 0.09));
    events.on('throw', (e) => this.spray(e.entity.center, 'gravity', 16, 5, 0.12));
    events.on('yank', (e) => this.spray(e.point, 'spark', 12, 4, 0.09));
    events.on('shove', (e) => {
      const from = e.point.add(e.direction.scale(1.2));
      for (let i = 0; i < 26; i++) {
        const v = e.direction.scale(13 + Math.random() * 9);
        v.addInPlaceFromFloats((Math.random() - 0.5) * 11, (Math.random() - 0.4) * 6, (Math.random() - 0.5) * 11);
        this.emit(from.clone(), v, 'gravity', 0.1 + Math.random() * 0.14, 0.3 + Math.random() * 0.15, 0);
      }
    });
    events.on('singularity', (e) => {
      this.burst(e.point, 6, 'gravity');
      this.spray(e.point, 'gravity', 40, e.on ? 6 : 16, 0.2);
    });
    events.on('strike', (e) => {
      this.spray(e.point, 'time', e.heavy ? 18 : 7, e.heavy ? 8 : 4.5, e.heavy ? 0.12 : 0.08);
      if (e.heavy) this.burst(e.point, 1.1, 'time');
    });
    events.on('dash', (e) => this.spray(e.from, 'time', 16, 4, 0.1));
    events.on('lull', (e) => this.burst(e.point, e.radius, 'time'));
    events.on('tempo', (e) => e.on && this.burst(game.player.position, 2.4, 'time'));
    events.on('timestop', (e) => {
      this.burst(e.point, e.on ? 16 : 7, 'time');
      this.spray(e.point, 'time', 40, 11, 0.12);
    });
    events.on('rewind', (e) => {
      for (const at of [e.from, e.to]) this.burst(at, 3, 'time');
    });
    events.on('bolt', (e) => this.spray(e.point, TONES[e.element], 3, 2.5, 0.08));
    events.on('spill', (e) => this.spray(e.point, TONES[e.element], e.element === 'water' ? 5 : 9, 4, 0.1));
    events.on('splash', (e) => e.kind === 'water' && this.spray(e.point, 'water', 8 + e.radius * 4, 2 + e.radius, 0.12));
    events.on('reaction', (e) => {
      if (e.kind === 'steam') this.spray(e.point, 'dust', 20, 4, 0.26);
      else this.burst(e.point, e.kind === 'shock' ? 2.2 : e.radius, e.kind === 'shock' ? 'storm' : 'fire');
      if (e.kind === 'shock') this.spray(e.point, 'storm', 22, 9, 0.09);
    });
    events.on('cataclysm', (e) => this.burst(e.point, 12, 'storm'));
    events.on('gate', (e) => this.spray(e.point, 'red', 26, 7, 0.2));
    events.on('death', (e) => {
      if (!e.entity) return;
      if (e.kind === 'enemy') this.spray(e.entity.center, 'red', 14, 5, 0.13);
      else this.spray(e.entity.center, 'dust', 14, 5, 0.18);
    });
  }

  /** One blast of each colour, kept for later. */
  rehearse(): void {
    this.images.rehearse();
    for (const color of Object.keys(this.spare) as BlastColor[]) {
      if (this.spare[color].length > 0) continue;
      const mesh = this.sphere(color);
      mesh.setEnabled(false);
      this.spare[color].push(mesh);
    }
  }

  update(time: number): void {
    if (this.game.paused || (this.game.day && this.game.day.phase !== 'play')) return;
    this.images.update(time);
    // In the world's own time: when that stands still, so do sparks in mid-air.
    const dt = time * this.game.player.world;
    this.ground.update(dt);
    this.trails(dt);
    const { singularity } = this.game;
    for (const mesh of [this.core, this.orb]) {
      mesh.setEnabled(singularity.active);
      mesh.position.copyFrom(singularity.center);
      mesh.rotation.addInPlaceFromFloats(dt * 3, dt * 4.1, 0);
    }
    const q = new Quaternion();
    const m = new Matrix();
    const s = new Vector3();
    this.shards.forEach((shard, i) => {
      if (shard.life <= 0) return;
      shard.life -= dt;
      shard.v.y -= GRAVITY * shard.weight * dt;
      shard.p.addInPlace(shard.v.scale(dt));
      if (shard.p.y < 0.04 && shard.v.y < 0 && shard.weight > 0) {
        shard.p.y = 0.04;
        shard.v.scaleInPlace(0.4);
        shard.v.y *= -0.6;
      }
      shard.turn.addInPlace(shard.spin.scale(dt));
      const size = shard.life <= 0 ? 0 : shard.size * Math.min(1, (shard.life / shard.total) * 1.8);
      Quaternion.RotationYawPitchRollToRef(shard.turn.x, shard.turn.y, shard.turn.z, q);
      Matrix.ComposeToRef(s.setAll(size), q, shard.p, m);
      m.copyToArray(this.matrices, i * 16);
    });
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('color');

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.time += dt;
      const t = Math.min(1, b.time / 0.28);
      const size = b.pull ? 1 - t * t : 1 - (1 - t) ** 3;
      b.mesh.scaling.setAll(Math.max(0.01, b.radius * size));
      b.mesh.visibility = 0.42 * (1 - t * t);
      if (t < 1) continue;
      b.mesh.setEnabled(false);
      this.bursts.splice(i, 1);
      this.spare[b.mesh.name as BlastColor].push(b.mesh);
    }
  }

  /** Violet flecks around a held body and behind a thrown one. */
  private trails(dt: number): void {
    this.trail += dt;
    if (this.trail < 0.03) return;
    this.trail = 0;
    const { grab, entities, modifiers, player, singularity, bolts, ground } = this.game;
    for (const { kind, mesh } of bolts.live) this.emit(mesh.position.clone(), Vector3.Zero(), kind, kind === 'fire' ? 0.26 : 0.14, 0.3, 0.2);
    for (const p of ground.patches) {
      if (p.kind === 'water' || p.kind === 'steam' || Math.random() > 0.35) continue;
      const a = Math.random() * 6.283;
      const r = Math.random() * p.radius;
      const at = new Vector3(p.at.x + Math.cos(a) * r, p.at.y + 0.2, p.at.z + Math.sin(a) * r);
      this.emit(at, new Vector3(0, 2.2 + Math.random() * 2.4, 0), p.kind === 'storm' ? 'storm' : 'fire', 0.06, 0.6, 0);
    }
    if (singularity.active) {
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * 6.283;
        const at = singularity.center.add(new Vector3(Math.cos(a) * 5, (Math.random() - 0.5) * 5, Math.sin(a) * 5));
        this.emit(at, singularity.center.subtract(at).scaleInPlace(2.2), 'gravity', 0.16, 0.42, 0);
      }
    }
    if (player.hover !== null || player.flying) this.spray(player.position.add(new Vector3(0, -0.9, 0)), 'gravity', 1, 1.4, 0.13);
    if (grab.held) {
      const { center, half } = grab.held.getBox();
      const r = Math.min(1.4, half.length() * 0.8);
      const a = Math.random() * 6.283;
      const y = (Math.random() - 0.5) * 1.6;
      const at = center.add(new Vector3(Math.cos(a) * r, y * r, Math.sin(a) * r));
      this.emit(at, center.subtract(at).scaleInPlace(1.6), 'gravity', modifiers.charged ? 0.15 : 0.07, 0.4, 0);
    }
    if (player.boost > 1) this.spray(player.position.add(new Vector3(0, -0.7, 0)), 'gravity', 1, 0.6, 0.12);
    for (const e of entities.all) {
      if (e.thrown && e.velocity().lengthSquared() > 60) this.emit(e.center.clone(), Vector3.Zero(), 'gravity', 0.17, 0.45, 0);
    }
  }

  private spray(at: Vector3, tone: Tone, count: number, speed: number, size: number, flat = false): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283;
      const up = flat ? Math.random() * 0.4 : Math.random() * 1.6 - 0.5;
      const v = new Vector3(Math.cos(a), up, Math.sin(a)).normalize().scaleInPlace(speed * (0.4 + Math.random() * 0.8));
      this.emit(at.clone(), v, tone, size * (0.6 + Math.random() * 0.9), 0.35 + Math.random() * 0.45, 1);
    }
  }

  private emit(p: Vector3, v: Vector3, tone: Tone, size: number, life: number, weight: number): void {
    const i = this.next;
    this.next = (i + 1) % MAX;
    const r = () => (Math.random() - 0.5) * 14;
    this.shards[i] = { p, v, spin: new Vector3(r(), r(), r()), turn: new Vector3(r(), r(), r()), size, life, total: life, weight };
    const tones = PALETTE[tone];
    const c = tones[Math.floor(Math.random() * tones.length)];
    this.colors.set([c.r, c.g, c.b, 1], i * 4);
  }

  private burst(at: Vector3, radius: number, color: BlastColor): void {
    const mesh = this.spare[color].pop() ?? this.sphere(color);
    mesh.setEnabled(true);
    mesh.position.copyFrom(at);
    this.bursts.push({ mesh, time: 0, radius, pull: color === 'gravity' });
  }

  private sphere(color: BlastColor): Mesh {
    const mesh = CreateSphere(color, { diameter: 2, segments: 5 }, this.game.scene);
    mesh.material = this.materials[color];
    mesh.isPickable = false;
    return mesh;
  }
}

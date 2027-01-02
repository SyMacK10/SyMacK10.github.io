import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { clamp01, lerp, wrapAngle } from '../core/math';
import { PROPS, SCORES, type Theme } from '../data';
import type { Entity } from '../entities/Entity';
import type { Game } from '../Game';
import type { Mixer } from './Mixer';
import type { Music } from './Music';

const RANGE = 46;
/** Metres between two footfalls. */
const STRIDE = 2.1;
/** Slowest hit that can be heard, and one as loud as they get. */
const QUIET = 2.2;
const LOUD = 20;
const LOW = 0.3;
const WARDEN_NEAR = 25;

const STINGS = { pick: [0, 7, 12], tier: [0, 3, 7, 12, 15, 19], captured: [12, 8, 3, 0], escaped: [0, 4, 7, 12, 16, 19, 24] };

/** Turns what the game announces into sound. Knows nothing about how a sound is made. */
export class Soundtrack {
  private walked = 0;
  private beat = 0;
  private phase = '';
  private hot = false;
  private readonly hum: Hum;
  private readonly air: Air;

  constructor(
    private readonly game: Game,
    private readonly mixer: Mixer,
    private readonly music: Music,
  ) {
    this.hum = new Hum(mixer.context, mixer.effects);
    this.air = new Air(mixer);
    const { events, player } = game;
    const at = (name: string, point: Vector3, gain = 1, rate = 1) => {
      const far = clamp01(1 - Vector3.Distance(point, player.position) / RANGE);
      mixer.play(name, { gain: gain * far * far, rate, pan: this.pan(point) });
    };
    const own = (name: string, gain = 1, rate = 1) => mixer.play(name, { gain, rate });

    events.on('grab', ({ entity }) => own('grab', 1, heft(entity.mass)));
    events.on('throw', ({ entity }) => {
      own('throw', 1, heft(entity.mass));
      own('launch', 0.6 + 0.4 * clamp01(entity.mass / 200), heft(entity.mass));
    });
    events.on('impact', ({ a, b, point, speed, thrown }) => {
      const loud = clamp01((speed - QUIET) / (LOUD - QUIET));
      if (loud <= 0) return;
      const gain = (0.12 + 0.88 * loud) * (thrown ? 1 : 0.6);
      const heavy = Math.max(a.mass, b && Number.isFinite(b.mass) ? b.mass : 0);
      at(material(a), point, gain, heft(a.mass));
      if (b) at(material(b), point, gain, heft(b.mass));
      else if (loud > 0.3) at('stone', point, gain * 0.7, heft(a.mass));
      if (heavy > 900 && speed > 7) at('crash', point, gain);
    });
    events.on('blast', ({ point, color, radius }) => {
      const gain = lerp(0.6, 1, clamp01(radius / 7));
      if (color === 'gravity') at('implosion', point, gain);
      else if (color === 'time') at('slow', point, gain, 1.3);
      else if (color === 'water') at('splash', point, 2 * gain, 0.55);
      else at('blast', point, gain);
      if (color === 'storm') at('zap', point, gain, 0.5);
      if (radius > 4.5) at('boom', point, gain);
    });
    events.on('thud', ({ point, strength }) => {
      at('slam', point, strength);
      if (strength > 0.7) at('boom', point, strength * 0.6);
    });
    events.on('shot', ({ point, heavy }) => at(heavy ? 'snipe' : 'shot', point, 1));
    events.on('warning', ({ point, memory }) => at('warning', point, memory ? 0.6 : 1, memory ? 0.7 : 1));
    events.on('gate', ({ point }) => {
      at('lock', point);
      if (game.day?.locksLeft === 0) {
        own('gate');
        own('open');
      }
    });
    events.on('yank', ({ point }) => at('yank', point));
    events.on('shove', () => {
      own('shove');
      own('launch', 0.5);
    });
    events.on('singularity', ({ on }) => {
      own(on ? 'open' : 'boom', 1, on ? 0.7 : 1);
      if (!on) own('shove', 1, 0.7);
    });
    events.on('strike', ({ point, heavy }) => {
      at('strike', point, heavy ? 1 : 0.7, heavy ? 0.7 : 1);
      own('swish', heavy ? 1 : 0.7);
    });
    events.on('dash', () => own('dash'));
    events.on('tempo', ({ on }) => own('slow', 1, on ? 1 : 1.7));
    events.on('lull', ({ point }) => at('slow', point));
    events.on('timestop', ({ on }) => own(on ? 'stop' : 'go'));
    events.on('rewind', () => own('stop', 1, 1.6));
    events.on('bolt', ({ element }) => own(element === 'fire' ? 'flame' : element === 'water' ? 'splash' : 'zap'));
    events.on('spill', ({ point, element }) => at(element === 'fire' ? 'flame' : element === 'water' ? 'splash' : 'zap', point, 0.6, 1.2));
    events.on('reaction', ({ point, kind }) => {
      at(kind === 'shock' ? 'zap' : kind === 'steam' ? 'hiss' : 'blast', point, 1, kind === 'shock' ? 0.55 : 0.8);
    });
    events.on('cataclysm', () => {
      own('stop', 1, 1.3);
      own('boom');
    });
    events.on('attune', () => own('attune'));
    events.on('train', ({ x, at: where }) => {
      const point = where ?? new Vector3(x, 1, player.position.z + 6);
      at('horn', point);
      at('train', point);
    });
    events.on('hurt', ({ amount }) => own('hurt', 0.45 + 0.55 * clamp01(amount / 25)));
    events.on('dodge', () => own('dodge'));
    events.on('jump', () => own('cloth'));
    events.on('land', ({ speed }) => own('land', clamp01(speed / 14)));
  }

  /** Every frame, paused or not. */
  update(dt: number): void {
    const { game, music, mixer } = this;
    const { day: run, player } = game;
    const { paused } = game;
    // In a menu, and when the world drags or stands still.
    mixer.muffle(paused ? run !== null && run.time > 0 : game.stop.active || game.tempo.active);
    this.follow();
    music.intensity = paused ? Math.min(0.1, this.intensity()) : this.intensity();
    music.update();
    this.air.update(game.theme, paused ? 0.4 : 1);
    this.hum.update(paused ? 0 : game.singularity.active ? 1 : game.grab.held ? 0.55 : 0, game.singularity.active ? 400 : (game.grab.held?.mass ?? 40), game.camera.swing.amount);
    if (paused || (run && run.phase !== 'play' && run.phase !== 'prologue')) return;
    if (player.grounded && !player.dodging) {
      this.walked += Math.hypot(player.velocity.x, player.velocity.z) * dt;
      if (this.walked > STRIDE) {
        this.walked = 0;
        mixer.play('step', { pan: Math.random() * 0.2 - 0.1 });
      }
    }
    const share = player.health / player.maxHealth;
    this.beat -= dt;
    if (player.alive && share < LOW && this.beat <= 0) {
      this.beat = lerp(0.62, 1.05, share / LOW);
      mixer.play('heart', { gain: 1 - share / LOW / 2 });
    }
  }

  /** What changes with the phase of the run. */
  private follow(): void {
    const { day: run } = this.game;
    const phase = run?.phase ?? 'play';
    // The title has the chords; the walk to work only the street.
    this.music.play(phase === 'prologue' && !this.game.paused ? null : SCORES[this.game.theme]);
    if (run && run.heat.full !== this.hot) {
      this.hot = run.heat.full;
      if (this.hot) this.mixer.play('siren');
    }
    if (phase === this.phase) return;
    if (phase === 'tier') this.music.sting(STINGS.tier);
    if (phase === 'over') this.music.sting(STINGS[run?.outcome ?? 'captured'], 0.17);
    if (this.phase === 'pick') this.mixer.play('take');
    this.phase = phase;
  }

  private intensity(): number {
    const { day: run, director, player } = this.game;
    if (!run) return 0.4;
    if (run.phase !== 'play' || run.settled) return 0;
    if (run.boss) return 1;
    const crowd = Math.min(1, [...director.list].filter((e) => e.alive && Vector3.Distance(e.position, player.position) < 22).length / 6);
    const hunted = run.warden && Vector3.Distance(run.warden.position, player.position) < WARDEN_NEAR ? 0.4 : 0;
    return clamp01(0.12 + run.heat.share * 0.6 + crowd * 0.25 + hunted);
  }

  private pan(point: Vector3): number {
    const { position, yaw } = this.game.camera;
    const dx = point.x - position.x;
    const dz = point.z - position.z;
    return Math.sin(wrapAngle(Math.atan2(dx, dz) - yaw)) * 0.75 * clamp01(Math.hypot(dx, dz) / 4);
  }
}

/** Heavier things sound lower. */
const heft = (mass: number): number => (Number.isFinite(mass) ? Math.min(1.35, Math.max(0.6, (mass / 50) ** -0.13)) : 0.8);

function material(e: Entity): string {
  if (e.kind === 'enemy') return e.type === 'drone' || e.type === 'warden' ? 'plate' : 'body';
  return PROPS[e.type]?.sound ?? 'plate';
}

/** The sound of holding something: two low strings that beat against each other. */
class Hum {
  private readonly gain: GainNode;
  private readonly strings: OscillatorNode[];
  private readonly filter: BiquadFilterNode;

  constructor(
    private readonly context: BaseAudioContext,
    out: AudioNode,
  ) {
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.filter = context.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 320;
    this.filter.connect(this.gain).connect(out);
    this.strings = [0, 9].map((detune) => {
      const o = context.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = detune;
      o.connect(this.filter);
      o.start();
      return o;
    });
  }

  update(level: number, mass: number, swing: number): void {
    const now = this.context.currentTime;
    this.gain.gain.setTargetAtTime(level * 0.11, now, 0.06);
    if (level === 0) return;
    const pitch = 92 * heft(mass) * (1 + swing * 0.5);
    for (const o of this.strings) o.frequency.setTargetAtTime(pitch, now, 0.08);
    this.filter.frequency.setTargetAtTime(260 + swing * 900, now, 0.08);
  }
}

const FADE = 1.2;
const AIR: Record<Theme, [recording: string, level: number]> = {
  street: ['street', 0.1],
  subway: ['subway', 0.05],
  yard: ['yard', 0.12],
  bridge: ['bridge', 0.2],
  downtown: ['street', 0.16],
  underground: ['subway', 0.07],
  railyard: ['yard', 0.13],
  river: ['bridge', 0.16],
};

/** The sound of the place itself. Each round fades into the next, so that no seam is heard. */
class Air {
  private readonly gain: GainNode;
  private place = '';
  private again = 0;

  constructor(private readonly mixer: Mixer) {
    this.gain = mixer.context.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(mixer.effects);
  }

  update(theme: Theme, level: number): void {
    const [place, loud] = AIR[theme];
    const { context } = this.mixer;
    const now = context.currentTime;
    this.gain.gain.setTargetAtTime(loud * level, now, 0.3);
    if (place === this.place && now < this.again) return;
    const buffer = this.mixer.buffer(place);
    if (!buffer) return;
    this.place = place;
    this.again = now + buffer.duration - FADE - 0.1;
    const s = context.createBufferSource();
    s.buffer = buffer;
    const g = context.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + FADE);
    g.gain.setValueAtTime(1, now + buffer.duration - FADE - 0.1);
    g.gain.linearRampToValueAtTime(0, now + buffer.duration - 0.1);
    s.connect(g).connect(this.gain);
    s.start(now);
  }
}

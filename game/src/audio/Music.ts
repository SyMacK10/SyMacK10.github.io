import { clamp01 } from '../core/math';

export interface Score {
  tempo: number;
  /** MIDI note of the bass. */
  root: number;
  /** One chord a bar, in semitones above the root. */
  chords: number[][];
  /** Sixteen steps; x is a note. */
  bass: string;
  /** Which chord notes the quick line runs through. */
  arp: number[];
  /** How bright it all is, in Hz. */
  tone: number;
}

/** Each layer comes in at one intensity and is all there at the next. */
const LAYERS = {
  pad: [-1, 0],
  bass: [0.02, 0.2],
  hats: [0.2, 0.4],
  drums: [0.34, 0.5],
  arp: [0.5, 0.72],
  lead: [0.78, 0.95],
} as const;
type Layer = keyof typeof LAYERS;
const LEVEL: Record<Layer, number> = { pad: 0.8, bass: 0.7, hats: 0.75, drums: 1, arp: 0.5, lead: 0.36 };

const STEPS = 16;
/** Notes are handed to the audio clock this far ahead, so a slow frame does not leave a hole. */
const AHEAD = 0.28;

const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** One loop per district, played live from a short score. The hotter it gets, the more layers join in. */
export class Music {
  /** 0 is only the chords, 1 everything. */
  intensity = 0;
  private score: Score | null = null;
  private readonly layers = {} as Record<Layer, GainNode>;
  private readonly noise: AudioBuffer;
  private readonly echo: DelayNode;
  private step = 0;
  private next = 0;

  constructor(
    private readonly context: BaseAudioContext,
    out: AudioNode,
  ) {
    for (const name of Object.keys(LAYERS) as Layer[]) {
      const g = context.createGain();
      g.gain.value = 0;
      g.connect(out);
      this.layers[name] = g;
    }
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.echo = context.createDelay(1);
    const again = context.createGain();
    again.gain.value = 0.34;
    const wet = context.createGain();
    wet.gain.value = 0.4;
    this.echo.connect(again).connect(this.echo);
    this.echo.connect(wet).connect(out);
  }

  play(score: Score | null): void {
    if (score === this.score) return;
    this.score = score;
    this.step = 0;
    this.next = this.context.currentTime + 0.1;
    if (score) this.echo.delayTime.value = (60 / score.tempo) * 0.75;
    else for (const g of Object.values(this.layers)) g.gain.setTargetAtTime(0, this.context.currentTime, 0.4);
  }

  /** Call every frame. */
  update(): void {
    const { score } = this;
    if (!score) return;
    const now = this.context.currentTime;
    // After a long silence, such as a hidden page, carry on from here rather than catch up.
    if (this.next < now - 0.5) this.next = now + 0.05;
    while (this.next < now + AHEAD) {
      this.place(score, this.step, this.next);
      this.next += 60 / score.tempo / 4;
      this.step = (this.step + 1) % (STEPS * score.chords.length);
    }
  }

  /** A few notes over the top: something was won or lost. */
  sting(notes: readonly number[], spacing = 0.11): void {
    const root = (this.score?.root ?? 38) + 24;
    const from = this.context.currentTime + 0.02;
    const g = this.context.createGain();
    g.gain.value = 0.3;
    g.connect(this.echo);
    g.connect(this.layers.pad);
    notes.forEach((n, i) => this.note(g, 'triangle', root + n, from + i * spacing, 0.5, 0.9, 3200));
  }

  private place(score: Score, step: number, at: number): void {
    const beat = 60 / score.tempo;
    const inBar = step % STEPS;
    if (inBar === 0) this.blend(at, beat);
    const chord = score.chords[Math.floor(step / STEPS)];
    const has = (layer: Layer) => share(layer, this.intensity) > 0;
    const { root, tone } = score;

    if (inBar === 0) {
      const bar = beat * 4;
      // Spread over two octaves, each note a little to one side.
      chord.forEach((n, i) => this.pad(root + 24 + n + (i === 1 ? 12 : 0), at, bar, tone, (i / (chord.length - 1)) * 1.2 - 0.6));
      this.note(this.layers.pad, 'sine', root + 12 + chord[0], at, 0.16, bar * 0.95, 400);
    }
    if (has('bass') && score.bass[inBar] === 'x') {
      const high = inBar % 8 === 6 ? 12 : 0;
      this.note(this.layers.bass, 'sawtooth', root + chord[0] + high, at, 0.42, beat * 0.42, 500 + tone * 0.9 * (0.4 + this.intensity));
      this.note(this.layers.bass, 'sine', root + chord[0], at, 0.24, beat * 0.45, 400);
    }
    if (has('hats') && inBar % 2 === 0) this.hiss(this.layers.hats, at, inBar % 4 === 2 ? 0.8 : 0.4, inBar % 8 === 6 ? 0.14 : 0.045, 7500);
    if (has('drums')) {
      if (inBar === 0 || inBar === 8 || (inBar === 10 && step >= STEPS * 2)) this.kick(at);
      if (inBar === 4 || inBar === 12) {
        this.hiss(this.layers.drums, at, 0.55, 0.17, 1300);
        this.note(this.layers.drums, 'triangle', 55, at, 0.3, 0.09, 2000);
      }
    }
    if (has('arp')) {
      const n = chord[score.arp[step % score.arp.length] % chord.length];
      const loud = inBar % 4 === 0 ? 0.6 : 0.38;
      this.note(this.layers.arp, 'square', root + 36 + n, at, loud, beat * 0.22, 1200 + tone);
      if (step % 2 === 0) this.note(this.echo, 'triangle', root + 36 + n, at, loud * 0.1, beat * 0.2, 2400);
    }
    if (has('lead') && inBar % 8 === 0) {
      const n = chord[(inBar === 0 ? 2 : 1) + (step >= STEPS * 2 ? 1 : 0)] ?? chord[2];
      this.note(this.layers.lead, 'sawtooth', root + 36 + n, at, 0.5, beat * 1.7, 1500 + tone);
      this.note(this.layers.lead, 'sawtooth', root + 36.09 + n, at, 0.5, beat * 1.7, 1500 + tone);
    }
  }

  private blend(at: number, beat: number): void {
    for (const [name, g] of Object.entries(this.layers) as [Layer, GainNode][]) {
      g.gain.setTargetAtTime(LEVEL[name] * share(name, this.intensity), at, beat * 0.8);
    }
  }

  private pad(note: number, at: number, length: number, tone: number, pan: number): void {
    const { context } = this;
    const g = context.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.085, at + length * 0.3);
    g.gain.setValueAtTime(0.085, at + length * 0.75);
    g.gain.linearRampToValueAtTime(0, at + length * 1.25);
    const f = context.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(tone, at);
    f.frequency.linearRampToValueAtTime(tone * (1.7 + this.intensity), at + length * 0.6);
    f.frequency.linearRampToValueAtTime(tone, at + length * 1.25);
    const side = context.createStereoPanner();
    side.pan.value = pan;
    f.connect(g).connect(side).connect(this.layers.pad);
    for (const detune of [-7, 6]) {
      const o = context.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hertz(note);
      o.detune.value = detune;
      o.connect(f);
      o.start(at);
      o.stop(at + length * 1.3);
    }
  }

  private note(out: AudioNode, type: OscillatorType, note: number, at: number, loud: number, length: number, bright: number): void {
    const { context } = this;
    const o = context.createOscillator();
    o.type = type;
    o.frequency.value = hertz(note);
    const f = context.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(bright, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, bright * 0.35), at + length);
    const g = context.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + 0.006);
    g.gain.setTargetAtTime(0, at + 0.02, length * 0.45);
    o.connect(f).connect(g).connect(out);
    o.start(at);
    o.stop(at + length * 2.6);
  }

  private kick(at: number): void {
    const { context } = this;
    const o = context.createOscillator();
    o.frequency.setValueAtTime(135, at);
    o.frequency.exponentialRampToValueAtTime(43, at + 0.09);
    const g = context.createGain();
    g.gain.setValueAtTime(0.7, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
    o.connect(g).connect(this.layers.drums);
    o.start(at);
    o.stop(at + 0.28);
  }

  private hiss(out: AudioNode, at: number, loud: number, length: number, above: number): void {
    const { context } = this;
    const s = context.createBufferSource();
    s.buffer = this.noise;
    const f = context.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = above;
    const g = context.createGain();
    g.gain.setValueAtTime(loud, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + length);
    s.connect(f).connect(g).connect(out);
    s.start(at, (at * 7.31) % 0.8);
    s.stop(at + length);
  }
}

function share(layer: Layer, intensity: number): number {
  const [from, to] = LAYERS[layer];
  return clamp01((intensity - from) / (to - from));
}

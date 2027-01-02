import { clamp, clamp01 } from '../core/math';

export interface SoundDef {
  files: string[];
  gain: number;
  /** Playback speed. */
  rate?: number;
  /** How much that varies from one time to the next. */
  spread?: number;
  /** Shortest time between two, in seconds. */
  gap?: number;
}

export interface Play {
  gain?: number;
  rate?: number;
  /** -1 left, 1 right. */
  pan?: number;
}

const VOICES = 22;
/** The files are quieter than the music. */
const EFFECTS_LIFT = 1.7;
const GAP = 0.045;
const SPREAD = 0.07;

/** Plays short sounds, and carries the two volumes everything goes through. */
export class Mixer {
  readonly music: GainNode;
  readonly effects: GainNode;
  /** Music goes through here, to be muffled while the game is paused. */
  readonly veil: BiquadFilterNode;
  private readonly master: GainNode;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly last = new Map<string, number>();
  private readonly turn = new Map<string, number>();
  private voices = 0;

  constructor(
    readonly context: BaseAudioContext,
    private readonly sounds: Record<string, SoundDef>,
  ) {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    limiter.connect(context.destination);
    this.master = context.createGain();
    this.master.connect(limiter);
    this.effects = context.createGain();
    this.effects.connect(this.master);
    this.veil = context.createBiquadFilter();
    this.veil.type = 'lowpass';
    this.veil.frequency.value = 18000;
    this.veil.connect(this.master);
    this.music = context.createGain();
    this.music.connect(this.veil);
  }

  add(name: string, buffer: AudioBuffer): void {
    this.buffers.set(name, buffer);
  }

  buffer(name: string): AudioBuffer | undefined {
    return this.buffers.get(name);
  }

  /** Squared, because that is closer to how loudness is heard. */
  setVolumes(master: number, music: number, effects: number): void {
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(master * master, now, 0.02);
    this.music.gain.setTargetAtTime(music * music, now, 0.02);
    this.effects.gain.setTargetAtTime(effects * effects * EFFECTS_LIFT, now, 0.02);
  }

  muffle(on: boolean): void {
    this.veil.frequency.setTargetAtTime(on ? 500 : 18000, this.context.currentTime, 0.12);
  }

  play(name: string, { gain = 1, rate = 1, pan = 0 }: Play = {}): void {
    const def = this.sounds[name];
    if (!def || gain < 0.02 || this.voices >= VOICES) return;
    const now = this.context.currentTime;
    if (now - (this.last.get(name) ?? -1) < (def.gap ?? GAP)) return;
    const turn = (this.turn.get(name) ?? Math.floor(Math.random() * def.files.length)) + 1;
    const buffer = this.buffers.get(def.files[turn % def.files.length]);
    if (!buffer) return;
    this.turn.set(name, turn);
    this.last.set(name, now);

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = (def.rate ?? 1) * rate * (1 + (Math.random() * 2 - 1) * (def.spread ?? SPREAD));
    const volume = this.context.createGain();
    volume.gain.value = def.gain * clamp01(gain);
    const side = this.context.createStereoPanner();
    side.pan.value = clamp(pan, -1, 1);
    source.connect(volume).connect(side).connect(this.effects);
    this.voices++;
    source.onended = () => {
      this.voices--;
      side.disconnect();
    };
    source.start();
  }
}

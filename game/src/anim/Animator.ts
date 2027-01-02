import type { Clip } from '../assets/Pack';
import { damp } from '../core/math';
import type { Pose, Rig } from './Rig';

export interface PlayOptions {
  /** Seconds to blend from whatever is showing. */
  fade?: number;
  loop?: boolean;
  speed?: number;
  /** Start again even if this clip is already playing. */
  restart?: boolean;
}

/** Plays clips on one character: a full-body layer with cross-fades, plus an upper-body overlay. */
export class Animator {
  readonly pose: Pose;
  /** Play rate of the current clip. */
  speed = 1;
  private readonly from: Pose;
  private readonly scratch: Pose;
  private current = '';
  private clip: Clip;
  private time = 0;
  private loop = true;
  private fade = 0;
  private fadeLeft = 0;
  private over: { name: string; clip: Clip; time: number; loop: boolean; hold: number; speed: number } | null = null;
  private overWeight = 0;
  private lastOver: Clip | null = null;
  private lastOverTime = 0;

  constructor(
    private readonly rig: Rig,
    private readonly upper: readonly boolean[],
    start = 'idle',
  ) {
    this.pose = rig.createPose();
    this.from = rig.createPose();
    this.scratch = rig.createPose();
    this.clip = rig.pack.clip(start);
    this.current = start;
    // Out of step with everyone else.
    this.time = Math.random() * this.clip.duration;
    rig.sample(this.clip, this.time, true, this.pose);
  }

  get playing(): string {
    return this.current;
  }

  has(name: string): boolean {
    return this.rig.pack.hasClip(name);
  }

  /** Ground speed at which a clip's feet do not slide. */
  stride(name: string): number | undefined {
    return this.rig.pack.clip(name).stride;
  }

  play(name: string, options: PlayOptions = {}): void {
    this.speed = options.speed ?? 1;
    if (name === this.current && !options.restart) return;
    this.current = name;
    this.clip = this.rig.pack.clip(name);
    this.time = 0;
    this.loop = options.loop ?? true;
    this.startFade(options.fade ?? 0.15);
  }

  /** Blend out of a pose set from outside, such as a ragdoll. */
  startFade(seconds: number): void {
    this.from.rotation.set(this.pose.rotation);
    this.from.hips.set(this.pose.hips);
    this.fade = this.fadeLeft = seconds;
  }

  /** Upper body only, on top of the legs. `hold` freezes the clip at that time. */
  overlay(name: string | null, options: { loop?: boolean; hold?: number; restart?: boolean; speed?: number } = {}): void {
    if (name === null) {
      this.over = null;
      return;
    }
    if (this.over?.name === name && !options.restart) return;
    this.over = {
      name,
      clip: this.rig.pack.clip(name),
      time: 0,
      loop: options.loop ?? false,
      hold: options.hold ?? Infinity,
      speed: options.speed ?? 1,
    };
  }

  update(dt: number): void {
    this.time += dt * this.speed;
    this.rig.sample(this.clip, this.time, this.loop, this.pose);
    if (this.fadeLeft > 0) {
      this.fadeLeft = Math.max(0, this.fadeLeft - dt);
      const t = this.fadeLeft / this.fade;
      this.rig.blend(this.pose, this.from, t * t * (3 - 2 * t));
    }
    const over = this.over;
    if (over) {
      over.time = Math.min(over.time + dt * over.speed, over.hold);
      this.lastOver = over.clip;
      this.lastOverTime = over.time;
      if (!over.loop && over.time >= over.clip.duration) this.over = null;
    }
    this.overWeight += ((over ? 1 : 0) - this.overWeight) * damp(over ? 22 : 10, dt);
    if (this.lastOver && this.overWeight > 0.01) {
      this.rig.sample(this.lastOver, this.lastOverTime, over?.loop ?? false, this.scratch);
      this.rig.blend(this.pose, this.scratch, this.overWeight, this.upper);
    }
  }
}

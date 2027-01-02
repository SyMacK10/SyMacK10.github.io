import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Glow } from './dressing';
import type { BoxDef } from '../world/LevelDef';
import type { Point, Shape } from './Shape';

/** One of the ways out of a place. All look as if they might be the one. */
export interface Way {
  /** No two in all of the day are called the same: what is known of each is kept by this name. */
  id: string;
  name: string;
  /** Where it is on the map. */
  at: [number, number];
  /** Two things to break before it does anything: where, and which way they face. */
  locks: [number, number, number, number][];
  /** Who keeps watch: type, x and z. */
  guards: [string, number, number][];
  /** What is worked at, as in "Break the bridge controls". */
  target: string;
  /** What it does once they are broken, for how many seconds, and what that teaches. */
  starts: string;
  takes: number;
  lesson: [title: string, text: string];
  /** The same in a few words, for the next day. */
  memory: string;
  /** What is in the way until it has run its course. */
  bar?: BoxDef;
  /** What is found there, if it leads nowhere. None: this is the way out. */
  pays?: { fragments: number; pick?: boolean; heal?: boolean };
}

/** Somewhere off the ground where a fight can last, out of reach of what lies below. */
export interface Ledge {
  x0: number;
  x1: number;
  /** Its two long sides, the open one first. */
  edge: number;
  back: number;
  top: number;
  roof: number;
}

/** How one gets away once the right way is open: by the next train, or on foot through somewhere. */
export type Away =
  | { by: 'train'; platform: Ledge; mark: Point }
  | {
      by: 'foot';
      /** Two corners of where one has to get to. */
      from: Point;
      to: Point;
      mark: Point;
      /** What to do then, and what stands still while an alarm is out. */
      go: string;
      sealed: string;
    };

/** A lettered board: which, its middle, which way is to its right for who reads it, and its width. Six times as wide as high. */
export interface Board {
  text: number;
  at: Point;
  right: [number, number];
  width: number;
}
export interface Lettering {
  text: string;
  ink: string;
  ground: string;
}

/** A part that moves once its way has been set going. */
export interface Moving {
  name: string;
  way: string;
  at: Point;
  shape(): Shape;
  /** `share`: how far it is, from 0 to 1. `t`: seconds since it was set going, if it was. */
  move(mesh: Mesh, share: number, t: number | undefined, time: number): void;
}

/** From one point on the ground to another. */
export type Line = readonly [x0: number, z0: number, x1: number, z1: number];

/** What the ways out look like. */
export interface Fittings {
  /** All that stands still. */
  still(): Shape;
  moving: readonly Moving[];
  /** Fields of light that close a street for good, how high they are, and one that may fail for a while. */
  fields: readonly Line[];
  high?: number;
  front?: { at: Line; way: string; /** `t`: seconds since then. */ on(t: number): boolean };
  boards: readonly Board[];
  /** An even number of them. */
  lettering: readonly Lettering[];
  /** Lamps, for as long as they are lit. */
  shine?(out: Glow[], started: (way: string) => boolean, time: number): void;
}

/** One of the places that a day leads through. */
export interface Place {
  id: string;
  name: string;
  /** Said on arrival, where nothing is known yet. */
  intro: string;
  find: string;
  /** Where the player is when not at one of the ways. */
  between: string;
  ways: readonly Way[];
  away: Away;
  fittings: Fittings;
  ledge?: Ledge;
  /** What an alarm at a dead end does, and for how many seconds nobody gets away because of it. */
  alarm: { text: string; seconds: number };
  /** How many are kept on the player at no heat and at full heat: fewer where there is less room to get out of their way. */
  active: readonly [number, number];
  /** Who comes as reinforcement, and what falls from above when there is nothing left to throw. */
  mix: Record<string, number>;
  stock: string[];
  /** Comes once the right way is opening. */
  boss?: string;
  /** Told on getting away. */
  ending: string[];
  /** Where that leads. None: out of the city. */
  next?: string;
  /** For the map: where rails run and where there is water. */
  map?: { rails?: readonly Line[]; water?: readonly Line[] };
}

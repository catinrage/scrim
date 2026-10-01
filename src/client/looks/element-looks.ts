/**
 * What the elements show and sound for an item (surfaces and the elements — ice, water, a storm's current, wind): an
 * item look's `elements`, read by the systems that draw them (client/systems/cryo-fx.ts, client/systems/arcana/).
 * Its own file: looks/types.ts is at the size a module may be.
 *
 * APPEND ONLY.
 */
import type { RGB } from "../../core/math";
import type { BurstLook } from "./types";

/**
 * A burst of water (an orb of it breaking: client/systems/arcana/water-fx.ts): a crown of water thrown up and out
 * that falls back in drops, a ring of white spray racing out low over the ground, a mist hanging over it for a
 * moment and a glint of the sky in it as it breaks.
 */
export interface GushLook {
  /** The crown: how many drops, how fast they are thrown out (m/s) and up (m/s). */
  readonly drops: number;
  readonly speed: number;
  readonly up: number;
  /** The water's colour (lit albedo), and the white of its spray. */
  readonly water: RGB;
  readonly spray: RGB;
  /** The ring of spray: puffs, how far it rolls out (m) and how long a puff lives (s). */
  readonly puffs: number;
  readonly roll: number;
  readonly life: number;
  /** Puffs of mist hanging over it. */
  readonly mist: number;
  /** The glint as it breaks (HDR) and its size (m). */
  readonly glint: RGB;
  readonly size: number;
}

/**
 * Lightning (a bolt and the arcs it chains on in: client/systems/arcana/lightning.ts): a jagged channel from where it
 * leaves to where it strikes — white-hot at its heart in a violet-blue glow, forks leaving it as it goes —, struck a
 * few times over as it flickers out, each stroke its own path; the flash that lights the scene round it for an
 * instant; sparks where it lands; and its thunder (audio/synth-thunder.ts).
 */
export interface LightningLook {
  /** The channel's heart (HDR, emissive over the scene) and its glow (HDR, additive); how wide each is drawn (m). */
  readonly core: RGB;
  readonly glow: RGB;
  readonly width: number;
  readonly halo: number;
  /** It is drawn in pieces this long (m), each strayed off its straight line by up to `jag` × the piece. */
  readonly piece: number;
  readonly jag: number;
  /** Forks off it every this many metres (about), each as long as this share of what is left of the channel. */
  readonly forkEvery: number;
  readonly fork: number;
  /** How long it shows (s), in how many strokes. */
  readonly time: number;
  readonly strokes: number;
  /** The flash along it: its light (HDR) and how far it reaches (m); and the screen's flash for an eye near it (0..1). */
  readonly light: RGB;
  readonly reach: number;
  readonly flash: number;
  /** Sparks thrown where it lands. */
  readonly sparks: number;
  /** An arc's width and brightness, as a share of the bolt's (a chain's jumps are thinner). */
  readonly arc: number;
}

export interface ElementLooks {
  /**
   * Thrown, it cracks open where it lands and its cold bursts out (its `area` starting: one whose payload is its area
   * alone, with no burst of its own): the flash, the shards, the crystals and the ring of vapour, as a freeze
   * grenade's `burst` (client/systems/cryo-fx.ts).
   */
  readonly crack?: BurstLook;
  /** Thrown, it bursts into water (its `burst` event): a crown thrown up and falling back, spray racing out low, a mist. */
  readonly gush?: GushLook;
  /** Its beam is a bolt of lightning (its `beam` events, and the `arc`s that chain on from it), with its thunder. */
  readonly lightning?: LightningLook;
}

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

export interface ElementLooks {
  /**
   * Thrown, it cracks open where it lands and its cold bursts out (its `area` starting: one whose payload is its area
   * alone, with no burst of its own): the flash, the shards, the crystals and the ring of vapour, as a freeze
   * grenade's `burst` (client/systems/cryo-fx.ts).
   */
  readonly crack?: BurstLook;
  /** Thrown, it bursts into water (its `burst` event): a crown thrown up and falling back, spray racing out low, a mist. */
  readonly gush?: GushLook;
}

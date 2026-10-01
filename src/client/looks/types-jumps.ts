/**
 * The looks of jumps (the sim's `warp`: a teleport's rift, a swap, a rewind) and of the bolts of light that carry
 * one — parts of an item's look (`ItemLook.warp`, `ItemLook.bolt`: client/looks/types.ts, which names them too).
 */
import type { RGB } from "../../core/math";

/**
 * A bolt of light in flight (client/systems/arcana/bolt-fx.ts, for an item of the `energy` fire style that names
 * one): a white-hot heart, two strands of light wound round it as it flies — each leaving its motes behind, so the
 * twist reads —, the light it carries; and as it leaves the hand, a burst of both strands' sparks and a small kick.
 */
export interface BoltLook {
  /** Its heart (HDR) and how big it is drawn (m). */
  readonly core: RGB;
  readonly size: number;
  /** The two strands (HDR), how far from its line they wind (m) and how many turns they make a metre. */
  readonly strands: readonly [RGB, RGB];
  readonly twist: number;
  readonly turns: number;
  /** How long a mote of a strand lingers behind it (s), and how far apart they are laid (m). */
  readonly trail: number;
  readonly every: number;
  /** The light it carries (HDR) and its reach (m). */
  readonly light: RGB;
  readonly reach: number;
  /** As it leaves: sparks out of the muzzle; the camera's kick back (m) and shake, for the local player. */
  readonly sparks: number;
  readonly kick: number;
  readonly shake: number;
}

/**
 * A jump as it is seen (the sim's `warp`, client/systems/arcana/warp-fx.ts): where the soldier left, the air closes on
 * a seam of light and motes are drawn into it; where it comes out the seam tears open — a flash and its light, a ring
 * racing out over the ground (and a ripple in the air), sparks thrown out, dust lifted. `style` says what else:
 * a `rift`'s seams stand upright and what was thrown shows where it will open (a ring that closes as its time runs
 * out); a `swap` draws a thread between the two places as they change hands; a `rewind` has no seams — the way it
 * came is laid in fading ghosts of the soldier (`ghosts`) with motes running back along it, rings close on where it
 * stands again, and for whoever went back what it saw before lingers over what it sees now (`dissolve`: the
 * afterimage pass; client/systems/arcana/rewind-fx.ts).
 */
export interface WarpLook {
  readonly style: "rift" | "swap" | "rewind";
  /** Its glow (HDR) and its white-hot heart (HDR). */
  readonly color: RGB;
  readonly core: RGB;
  /** The flash where it comes out: its light (HDR) and reach (m), how long it lasts (s). */
  readonly light: RGB;
  readonly reach: number;
  readonly time: number;
  /** The seam: how tall it stands (m) and how long it takes to close (s). */
  readonly seam: number;
  readonly close: number;
  /** Motes drawn in where it left, sparks thrown out where it arrives. */
  readonly motes: number;
  readonly sparks: number;
  /** The ring over the ground where it comes out: how far it races (m), how hard it bends the picture (0..1). */
  readonly ring: number;
  readonly warp: number;
  /** A jump that could not happen (`warpFail`): the colour of its fizzle (HDR). */
  readonly fail: RGB;
  /** A second colour, for a jump that takes two (a swap): one comes out in `color`, the other in this (HDR). */
  readonly other?: RGB;
  /** The way it came (a `warp` with a `path`: a rewind), laid in ghosts of the soldier as it stood when it went. */
  readonly ghosts?: GhostLook;
  /** For whoever jumped: how long what it saw before lingers over what it sees now (s; absent: a cut). */
  readonly dissolve?: number;
}

/**
 * A trail of ghosts (client/rig/ghosts.ts): copies of a soldier as it stood, left along a way it came — nearer where
 * it went, more solid — that fade one after another from the far end.
 */
export interface GhostLook {
  /** How many at most, and how far apart at least along the way (m). */
  readonly count: number;
  readonly gap: number;
  /** How solid the most solid is (0..1), how long each takes to fade (s), and how long the fading takes to run the trail (s). */
  readonly alpha: number;
  readonly fade: number;
  readonly sweep: number;
}

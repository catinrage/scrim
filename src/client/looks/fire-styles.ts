/**
 * Fire-effect styles (docs/design/foundation.md §3.10): what an item's Fire
 * looks and sounds like beyond its own numbers, named by its look's `fire`.
 * Today's four are parameter sets the effects and the audio read — a gun, a
 * shotgun (a gun whose rounds are pellets: short thin tracers, more sparks at
 * the muzzle, half the dust and chips and a smaller hole where each strikes,
 * quieter one by one, a spray of fine blood), a blade, a throw. A style that
 * draws differently (a beam, a stream, a minigun's burr) comes with its own
 * module and a line here.
 */
import type { FireStyleId } from "./types";

export interface FireStyle {
  /** Sparks out of the muzzle with each shot. */
  readonly muzzleSparks: number;
  /** Its rounds are pellets (a shotgun's). */
  readonly pellets: boolean;
  /** What its blows sound like on bodies and walls: a round's, a blade's, or none of their own (a blast has its boom). */
  readonly strike: "round" | "blade" | "none";
}

export const FIRE_STYLES: Readonly<Record<FireStyleId, FireStyle>> = {
  gun: { muzzleSparks: 3, pellets: false, strike: "round" },
  shotgun: { muzzleSparks: 7, pellets: true, strike: "round" },
  melee: { muzzleSparks: 0, pellets: false, strike: "blade" },
  throw: { muzzleSparks: 0, pellets: false, strike: "none" },
};

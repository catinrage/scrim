/**
 * How a shell's coming is shown (a projectile look's `warn`: client/looks/types.ts; drawn by client/systems/build/
 * shell-warning.ts).
 */
import type { RGB } from "../../core/math";

/**
 * A warning on the ground where a shell will land (its `incoming`'s point), for whoever sees that ground: a ring as
 * wide as its burst — its payload's radius × `share` —, a second closing from it to the middle as the shell comes
 * down, and a cross at the middle. Lines of light (they keep their colour by day), a little glow by night.
 */
export interface WarnLook {
  /** Its colour (HDR). */
  readonly color: RGB;
  /** The ring's radius as a share of its burst's (1: where the burst reaches nothing). */
  readonly share: number;
}

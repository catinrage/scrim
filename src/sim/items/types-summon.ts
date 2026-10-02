/**
 * Actions that bring something into the world from elsewhere (parts of `ActionDef`, sim/items/types.ts, which names
 * them too): a call — something called down out of the sky on a point its user sees (sim/items/call.ts).
 */
import type { ChannelBreaks, ProjectileId } from "./types";

/**
 * Called down out of the sky (sim/items/call.ts: a scroll that calls a meteor): Fire pressed with one up in hand, on a
 * point its user sees (the perception service's `canSeePoint`: its screen, the weather, walls and smoke) no further
 * than `range` m off, starts a channel of `time` s — the button held all along —; done, the point still seen, what
 * `projectile` names is put `height` m over it and `slant` m back along the user's aim, flying straight at it so as to
 * strike its ground `fall` s later, the user's (the kill is its), and one of the stack is used up. What it does on
 * the way and where it lands is its projectile's: its whistle (`incoming`), the roofs and walls in its way, its blast.
 * A press on a point it cannot be called on starts nothing, and `callRefused` says why.
 */
export interface CallAction {
  readonly kind: "call";
  /** What comes down. */
  readonly projectile: ProjectileId;
  /** s the channel takes, its button held all along (0: at once). */
  readonly time: number;
  /** m: the farthest point it can be called on (centre to point). */
  readonly range: number;
  /** s from the call until it strikes the ground it was called on. */
  readonly fall: number;
  /** m over that ground it starts, and m back from it along the caller's aim: the slant it comes in on. */
  readonly height: number;
  readonly slant: number;
  /** What else stops its channel short: a run, a blow landing. */
  readonly breaks?: ChannelBreaks;
}

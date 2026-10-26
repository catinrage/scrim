/**
 * Base war's events (sim/basewar/), part of the sim's event map (sim/events.ts: `SimEventMap` extends this).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface BaseWarEvents {
  /**
   * News of a base war (its state, `state.mode.state`, holds the same: the HUD reads that). Everyone's: nothing in base
   * war is hidden. About team `team` (an index into `state.teams`), a number `value`, a thing `id` (-1: none) at (x, y):
   * - "shield-down", "shield-up": `team`'s HQ (`id`) lost its shield, or has it again;
   * - "pad": `team` took forward pad `value` (an index into the state's pads; `team` -1: it is nobody's now);
   * - "age": `team`'s HQ reached age `value`;
   * - "built": a building `id` of `team` was ordered up (`value`: what it cost);
   * - "upgraded": `team`'s building `id` became a tier up (`value`: what it cost);
   * The match's end and the next match are the `mode` event's ("end", "start").
   */
  basewar: { what: string; team: number; value: number; id: number; x: number; y: number };
}

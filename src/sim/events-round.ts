/**
 * The events of a mode that plays in rounds, whatever the mode (sim/round-reset.ts), part of the sim's event map
 * (sim/events.ts: `SimEventMap` extends this — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface RoundEvents {
  /**
   * The world was reset for a round — a new round of Strike, the next match of a deathmatch: any mode that begins one
   * (sim/round-reset.ts `resetForRound`). What the round before left is gone from the sim — `cleared` round-scoped
   * things taken away; `restored` of the map's pieces, tiles and lamps put back as the match began
   * (sim/round-restore.ts) — and everyone stands where the mode put it (their `spawn`s came first). A client forgets
   * the round's marks with it: bodies, blood, holes, scorches, casings, embers (client/round-clean.ts). `mode` is the
   * mode's id.
   */
  roundReset: { mode: string; cleared: number; restored: number };
}

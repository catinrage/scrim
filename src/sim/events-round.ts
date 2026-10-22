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
  // appended (Elimination, the base game of rounds: sim/rounds/base.ts)
  /**
   * A game of rounds moved on (sim/rounds/machine.ts) — Elimination and the games built on it that say no words of
   * their own (Strike says its own: `strike`). Its state (`state.mode.state`) holds the same: the HUD reads that.
   * `what`, in round `round` (1 the first), about team `team` (an index into `state.teams`; -1: none), done by `by`
   * (a soldier's id; -1: nobody), with a number (`value`) and a word (`note`) of its own:
   * - "freeze": the round begins — everyone is back at its spawns, held there; `value` the seconds until it goes live
   *   (every soldier's `spawn` came first);
   * - "live": the round is on; `value` its seconds on the clock (0: it has none);
   * - "won": the round is over — `team` won it (-1: drawn); `note` why ("eliminated": nobody of the other teams is
   *   alive; "time": the clock ran out — the team with more alive has it; else a script's word); `value` the rounds
   *   that team has won now;
   * - "match": the match is over — `team` won it (-1: a draw); `note` why ("score": it reached the rounds that win;
   *   "rounds": every round was played); `value` the winner's rounds. A `mode` "end" comes with it.
   */
  round: { what: string; round: number; team: number; by: number; value: number; note: string };
}

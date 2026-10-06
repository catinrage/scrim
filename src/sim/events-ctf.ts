/**
 * Capture the Flag's events (sim/ctf/; sim/teams/mode-ctf.ts), part of the sim's event map (sim/events.ts:
 * `SimEventMap` extends this — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface CtfEvents {
  /**
   * A flag (entity `entityId`, sim/ctf/flag.ts) — team `team`'s (an index into `state.teams`) — moved on, at (x, y)
   * where it is now; `by` who did it (a soldier's id; -1: nobody, its own clock), `side` that soldier's team (-1):
   * - "taken": an enemy of its team took it — `note` "stand" (from its stand at home) or "field" (where it lay);
   * - "dropped": its carrier let go of it where it stood — `note` why: "died", "gone" (left the match), "dropped" (G,
   *   where the flag's definition allows it);
   * - "returned": it went home — `note` why: "touch" (one of its own team touched it where it lay), "time" (its clock
   *   ran out), "reach" (it lay where nobody can walk to); (x, y) where it lay;
   * - "captured": `by` brought it to its own base while its own flag was home — `side` scored; `value` that team's
   *   captures now. The flag is home again (no "returned" follows).
   * All of it is everyone's news: both flags are objective markers every player knows.
   */
  flag: { what: string; entityId: number; team: number; by: number; side: number; x: number; y: number; note: string; value: number };
}

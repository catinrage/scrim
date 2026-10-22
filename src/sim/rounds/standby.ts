/**
 * A round's freeze, on the soldiers (sim/rounds/machine.ts): while it lasts everyone stands by — the `standby` status
 * (content/statuses.ts): no step, no shot, hands free to buy and to ready —, and as the round goes live it is let go.
 */
import type { SimContext } from "../context";
import { applyStatus, endStatus } from "../damage/status";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { ROUND_PHASE, type RoundsState } from "./types";

/** The status everyone bears through a round's freeze (content/statuses.ts). */
export const STANDBY = "standby";

/**
 * Soldier `s` stands by until the freeze ends (nothing outside one, or with no time left of it). The status runs out
 * by itself on the tick the round goes live — one tick after its hold does (sim/damage/status-phase.ts) —, so a
 * client that predicts its own soldier lets it go on the very tick the server does.
 */
export function standBy(ctx: SimContext, st: Readonly<Pick<RoundsState, "phase" | "phaseEnds">>, s: Soldier): void {
  if (st.phase !== ROUND_PHASE.Freeze || !s.alive) return;
  const hold = st.phaseEnds - ctx.state.time - TICK_DT;
  if (hold > 0) applyStatus(ctx, s, STANDBY, 1, { source: "world", by: -1, hold });
}

/** The freeze is over: whoever still stands by is let go. */
export function standUp(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) endStatus(ctx, s, STANDBY, "faded");
}

/**
 * How an objective says its word (docs/plan M6: "the bomb adds its own ways
 * through hooks"). The round machine (sim/strike/round.ts) knows nothing of
 * bombs: it knows that an objective may be **live for a side**, and that an
 * objective may **end the round for a side, for a reason**. Whatever the
 * objective is — the bomb another agent builds, a hostage, a flag — calls
 * these, from its own entity's step or its own channel's end:
 *
 * - `objectiveLive(ctx, side, what, by, lasts)`: it is live for `side` from
 *   now (the bomb is planted: the attackers'). From this tick the clock no
 *   longer ends the round, and that side's deaths no longer lose it — the
 *   objective fights on for them; the other side dead still wins it for
 *   `side`. Said to everyone (`strike` "objective"), and kept in the state
 *   (`StrikeState.objective`: who, what, since when, until when by its own
 *   clock) for the HUD and the bots.
 * - `objectiveEnds(ctx, side, reason, by)`: the round is over, `side` has it,
 *   for `reason` — the objective's own word ("exploded": the attackers';
 *   "defused": the defenders'), which the round's pay is looked up by
 *   (content/strike.ts STRIKE_ECONOMY.win: an objective's rate unless the
 *   table names the reason).
 * - `objectiveOff(ctx)`: it is live no more and the round goes on by the
 *   clock and the count of the living, as before.
 * - `objectiveBonus(ctx, soldierId, name)`: its own bonus by name, from the
 *   same table (`STRIKE_ECONOMY.bonus`: "planted", "defused" — the bomb's to
 *   add), paid to whoever it names — in any phase of a match (a defuse ends
 *   the round and is paid after it).
 *
 * The first three answer false outside a live round of Strike, and the bonus
 * 0 outside a match of it: an objective need not ask what mode or phase it is.
 */
import type { SimContext } from "../context";
import { payBonus } from "./economy";
import { endRound } from "./round";
import { announce, noObjective, roundLive, strikeOf, teamOn } from "./state";

/** An objective is live for `side` from now (see the header). `lasts`: the seconds it runs by its own clock (0: it says none). */
export function objectiveLive(ctx: SimContext, side: number, what: string, by = -1, lasts = 0): boolean {
  const st = strikeOf(ctx.state);
  const team = teamOn(ctx.state, side);
  if (!st || !roundLive(st) || team < 0) return false;
  const now = ctx.state.time;
  st.objective = { side, what, by, since: now, until: lasts > 0 ? now + lasts : -1 };
  announce(ctx, st, "objective", { team, side, by, value: lasts, note: what });
  return true;
}

/** The objective is live no more; the round goes on (see the header). */
export function objectiveOff(ctx: SimContext): boolean {
  const st = strikeOf(ctx.state);
  if (!st || !roundLive(st) || st.objective.side < 0) return false;
  st.objective = noObjective();
  return true;
}

/** The objective ends the round for `side`, for `reason` (see the header); `by`: whoever did it. */
export function objectiveEnds(ctx: SimContext, side: number, reason: string, by = -1): boolean {
  const st = strikeOf(ctx.state);
  const team = teamOn(ctx.state, side);
  if (!st || !roundLive(st) || team < 0) return false;
  endRound(ctx, st, team, reason, by);
  return true;
}

/** Soldier `soldierId` is paid the objective's bonus `name` (see the header): what it got. */
export function objectiveBonus(ctx: SimContext, soldierId: number, name: string): number {
  const st = strikeOf(ctx.state);
  const s = ctx.state.soldiers.find((o) => o.id === soldierId);
  return st && s ? payBonus(ctx, st, s, name) : 0;
}

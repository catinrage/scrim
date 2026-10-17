/**
 * Strike's rounds at a script's word (M10 SC2): what a script calls — from a hook or a listener, inside the tick — to
 * move the round machine on (sim/strike/round.ts) without waiting for its clock. Each is what the machine does itself
 * when its time comes, so the `roundPhase` and `matchEnd` hooks are asked as ever. False where the match is not
 * Strike's, or its round is not in the phase it moves on from.
 */
import type { SimContext } from "../context";
import { afterRound, endMatch, endRound, goLive } from "./round";
import { strikeOf } from "./state";
import { STRIKE_PHASE, type StrikeState } from "./types";

/** Strike's state in `ctx`'s match, if it is one, in phase `phase`. */
function inPhase(ctx: SimContext, phase: string): StrikeState | null {
  const st = strikeOf(ctx.state);
  return st && st.phase === phase ? st : null;
}

/** The freeze over now: the round live. */
export function startRound(ctx: SimContext): boolean {
  const st = inPhase(ctx, STRIKE_PHASE.Freeze);
  if (!st) return false;
  goLive(ctx, st);
  return st.phase === STRIKE_PHASE.Live;
}

/** The live round over now, won by `team` for `reason`. */
export function finishRound(ctx: SimContext, team: number, reason = "script"): boolean {
  const st = inPhase(ctx, STRIKE_PHASE.Live);
  if (!st) return false;
  endRound(ctx, st, team, reason);
  return st.phase === STRIKE_PHASE.Over;
}

/** The round's end over now: the next round's freeze — or the match's end, if this was its last. */
export function nextRound(ctx: SimContext): boolean {
  const st = inPhase(ctx, STRIKE_PHASE.Over);
  if (!st) return false;
  afterRound(ctx, st);
  return st.phase !== STRIKE_PHASE.Over;
}

// appended (M10 SC3: a script ends the match — src/script/host/natives/match.ts)
/** The match over now, won by `team` (-1: a draw), for `reason`: its `matchEnd` hooks are asked, as when its rounds end it. */
export function finishMatch(ctx: SimContext, team: number, reason = "script"): boolean {
  const st = strikeOf(ctx.state);
  if (!st || st.phase === STRIKE_PHASE.End) return false;
  return endMatch(ctx, st, team, reason);
}

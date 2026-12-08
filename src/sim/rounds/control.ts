/**
 * A game of rounds at a script's word (M10 SC2; sim/rounds/): what a script calls — from a hook or a listener, inside
 * the tick — to move the round machine on (sim/rounds/machine.ts) without waiting for its clock, in any mode of
 * rounds (Elimination, Strike, Wildcard …). Each is what the machine does itself when its time comes, so the
 * `roundPhase` and `matchEnd` hooks are asked as ever. False where the match is not of rounds, or its round is not in
 * the phase it moves on from.
 */
import type { SimContext } from "../context";
import { modeOf } from "../teams/mode-registry";
import { afterRound, endRound, endRounds, goLive } from "./machine";
import { roundsOf } from "./state";
import { ROUND_PHASE, type RoundSpec, type RoundsState } from "./types";

/** The match of rounds in `ctx` and its machine's spec, if it is one. */
function machineOf(ctx: SimContext): { readonly st: RoundsState; readonly spec: RoundSpec } | null {
  const st = roundsOf(ctx.state);
  const spec = modeOf(ctx).rounds;
  return st && spec ? { st, spec } : null;
}

/** The match of rounds in `ctx`, in phase `phase`. */
function inPhase(ctx: SimContext, phase: string): { readonly st: RoundsState; readonly spec: RoundSpec } | null {
  const m = machineOf(ctx);
  return m && m.st.phase === phase ? m : null;
}

/** The freeze over now: the round live. */
export function startRound(ctx: SimContext): boolean {
  const m = inPhase(ctx, ROUND_PHASE.Freeze);
  if (!m) return false;
  goLive(ctx, m.st, m.spec);
  return m.st.phase === ROUND_PHASE.Live;
}

/** The live round over now, won by `team` for `reason` (-1: drawn, where the game has draws). */
export function finishRound(ctx: SimContext, team: number, reason = "script"): boolean {
  const m = inPhase(ctx, ROUND_PHASE.Live);
  if (!m) return false;
  endRound(ctx, m.st, m.spec, team, reason);
  return m.st.phase === ROUND_PHASE.Over;
}

/** The round's end over now: the next round's freeze — or the match's end, if this was its last. */
export function nextRound(ctx: SimContext): boolean {
  const m = inPhase(ctx, ROUND_PHASE.Over);
  if (!m) return false;
  afterRound(ctx, m.st, m.spec);
  return m.st.phase !== ROUND_PHASE.Over;
}

// appended (M10 SC3: a script ends the match — src/script/host/natives/match.ts)
/** The match over now, won by `team` (-1: a draw), for `reason`: its `matchEnd` hooks are asked, as when its rounds end it. */
export function finishMatch(ctx: SimContext, team: number, reason = "script"): boolean {
  const m = machineOf(ctx);
  if (!m || m.st.phase === ROUND_PHASE.End) return false;
  return endRounds(ctx, m.st, m.spec, team, reason);
}

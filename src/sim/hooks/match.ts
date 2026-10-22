/**
 * The match's course (M10 SC2).
 *
 * - **roundPhase** — a round's phase about to change (the round machine of any game of rounds, sim/rounds/machine.ts: freeze → live,
 *   live → over, over → the next freeze or the end). Into "over", change who won it (`winner`, a team in play) and
 *   why (`reason`); cancel and the phase stays as it is — the freeze holds, the round plays on, the end of the round
 *   lasts — and the hooks are asked again the next tick it would change (a script that holds a phase says when to let
 *   it go). A script ends or starts a round itself through sim/rounds/control.ts, which these hooks hear too.
 * - **matchEnd** — the match about to end (a mode of a score or a time: sim/teams/match.ts; Strike's; Nightfall's):
 *   change the `winner` (a team in play, -1: a draw); cancel and **play goes on** — asked again whenever the mode
 *   would end it (each tick past a limit, each round past the last): a script that keeps playing says when to stop.
 */
import type { SimContext } from "../context";
import { propose, type Changes, type HookList, type Intervene } from "./list";

/** A round's phase about to change. */
export interface RoundPhaseProposal {
  readonly mode: string;
  readonly round: number;
  readonly from: string;
  readonly to: string;
  /** Into "over": the team that won it (else -1). */
  readonly winner: number;
  /** Into "over": why ("eliminated", "time", an objective's); else "". */
  readonly reason: string;
}
export type RoundPhaseHook = Intervene<RoundPhaseProposal>;
const ROUND_CHANGES: Changes<RoundPhaseProposal> = { winner: "int", reason: "string" };

/** The match about to end. */
export interface MatchEndProposal {
  readonly mode: string;
  /** The team that wins it (-1: nobody, a draw). */
  readonly winner: number;
  /** Why ("score", "time", "rounds" …). */
  readonly reason: string;
}
export type MatchEndHook = Intervene<MatchEndProposal>;
const MATCH_END_CHANGES: Changes<MatchEndProposal> = { winner: "int" };

/** Is `team` a team in play (or -1, nobody's: `nobody` lets it be)? */
const teamIn = (ctx: SimContext, team: number, nobody: boolean): boolean => (nobody && team === -1) || (team >= 0 && team < ctx.state.teams.length);

/**
 * A round's phase about to go `from` → `to`: the winner and reason it goes with (the hooks' where they changed them
 * — a winner that is no team is not taken), or null: it stays.
 */
export function askRound(ctx: SimContext, list: HookList<RoundPhaseHook>, round: number, from: string, to: string, winner = -1, reason = ""): { readonly winner: number; readonly reason: string } | null {
  if (list.size === 0) return { winner, reason };
  const p = propose(ctx, list, { mode: ctx.state.mode.id, round, from, to, winner, reason }, ROUND_CHANGES);
  if (!p) return null;
  return { winner: teamIn(ctx, p.winner, to !== "over") ? p.winner : winner, reason: p.reason };
}

/** The match about to end, won by `winner` (-1: a draw): who wins it (the hooks' say), or null — play goes on. */
export function askMatchEnd(ctx: SimContext, list: HookList<MatchEndHook>, winner: number, reason: string): number | null {
  if (list.size === 0) return winner;
  const p = propose(ctx, list, { mode: ctx.state.mode.id, winner, reason }, MATCH_END_CHANGES);
  if (!p) return null;
  return teamIn(ctx, p.winner, true) ? p.winner : winner;
}

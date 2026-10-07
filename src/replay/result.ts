/**
 * How a match stands, in words anyone may read (a replay's header prints it:
 * src/replay/header.ts; a list of tapes shows who won): read off the mode's
 * own state by its shape — a match that plays to a score or a clock
 * (sim/teams/match.ts), a heist (sim/heist/) — never by the mode's id. A
 * mode with no end (the sandbox) has none to tell.
 */
import { heistOf } from "../sim/heist/state";
import { HEIST_RESULT, HEIST_SIDE } from "../sim/heist/types";
import { rosterOf } from "../sim/interest/roster";
import type { KnownState } from "../sim/known";
import { matchOf, matchOver } from "../sim/teams/match";
import type { ModeState } from "../sim/teams/modes";
import { teamDef, type TeamsView } from "../sim/teams/teams";
import { lengthText } from "./header";

/** A match's end: how it came ("score", "time", "won", "lost"), who won (a side's index or a soldier's id; -1: nobody), and the same in words. */
export interface MatchResult {
  readonly ended: string;
  readonly winner: number;
  readonly result: string;
}

/** What reads a result: the mode's state, the sides, and who is in the match. */
export type ResultState = { readonly mode: { readonly state: ModeState } } & TeamsView & Pick<KnownState, "roster" | "soldiers">;

/** The side's name at `team`, or "" for one that is not in play. */
const sideName = (state: TeamsView, team: number): string => (state.teams[team] ? teamDef(state, team).name : "");

/** How the match of `state` ended, or null: it has no end, or has not reached it. */
export function resultOf(state: ResultState): MatchResult | null {
  const match = matchOf(state);
  if (match) {
    if (!matchOver(match)) return null;
    if (match.winner < 0) return { ended: match.endedBy, winner: -1, result: "A draw" };
    // (Sides play for a side's score; where there is one side, everyone plays for themselves: the winner is a soldier.)
    const name = state.teams.length > 1 ? sideName(state, match.winner) : (rosterOf(state).find((r) => r.id === match.winner)?.name ?? "");
    return { ended: match.endedBy, winner: match.winner, result: name === "" ? "Over" : `${name} won` };
  }
  const heist = heistOf(state);
  if (heist && heist.result !== HEIST_RESULT.Playing) {
    const won = heist.result === HEIST_RESULT.Won;
    const side = sideName(state, won ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards);
    return { ended: heist.result, winner: won ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards, result: won ? `${side || "The thieves"} got out${heist.stars > 0 ? ` · ${"★".repeat(Math.min(3, heist.stars))}` : ""}` : `${side || "The guards"} caught everyone` };
  }
  return null;
}

/**
 * What a tape of a match that had not ended says of it, and how long it is: that the match was left (`left`), that it
 * was started again before its end (`restarted`: a server's restart), that the tape was full (`full`: the match went
 * on), or neither — a tape kept while the match ran ("").
 */
export const unfinished = (steps: number, why: "left" | "full" | "restarted" | ""): MatchResult => ({
  ended: why,
  winner: -1,
  result: why === "left" ? `Left after ${lengthText(steps)}` : why === "restarted" ? `Restarted after ${lengthText(steps)}` : `The first ${lengthText(steps)}`,
});

/**
 * Reading a game of rounds (sim/rounds/): its state as the rules, the HUD, a script and the tests read it, and the
 * questions they ask of it.
 */
import type { KnownSoldier } from "../known";
import type { ModeState } from "../teams/mode-registry";
import { ROUND_PHASE, type RoundsState } from "./types";

/** The match of rounds in play (its state: Elimination's, Strike's, Wildcard's …), or null: another mode. */
export function roundsOf(state: { readonly mode: { readonly state: ModeState } }): RoundsState | null {
  const st = state.mode.state;
  return typeof st.phase === "string" && typeof st.round === "number" && typeof st.freezeTime === "number" && Array.isArray(st.history) ? (st as RoundsState) : null;
}

/** Is a round being played (live: kills score)? */
export const roundOn = (st: Readonly<Pick<RoundsState, "phase">>): boolean => st.phase === ROUND_PHASE.Live;

/** Is the match over? */
export const roundsOver = (st: Readonly<Pick<RoundsState, "phase">>): boolean => st.phase === ROUND_PHASE.End;

/** Seconds left of the phase on its clock (Infinity: no clock ends it). */
export const roundLeft = (now: number, st: Readonly<Pick<RoundsState, "phaseEnds">>): number => (st.phaseEnds < 0 ? Number.POSITIVE_INFINITY : Math.max(0, st.phaseEnds - now));

/** A soldier that counts in a round: a player (something summoned is nobody's team mate — sim/summons/). */
const counts = (s: Readonly<Pick<KnownSoldier, "summon">>): boolean => s.summon === null;

/** How many of team `team` are in the match, and how many of them live. */
export function headcount(soldiers: readonly Readonly<KnownSoldier>[], team: number): { all: number; alive: number } {
  let all = 0;
  let alive = 0;
  for (const s of soldiers) {
    if (s.team !== team || !counts(s)) continue;
    all++;
    if (s.alive) alive++;
  }
  return { all, alive };
}

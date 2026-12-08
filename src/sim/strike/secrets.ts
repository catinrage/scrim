/**
 * What each side of a match of Strike may know of its state (`GameModeDef.project`; docs/plan principle 6: "the
 * server only sends a client what its player may know" — sim/interest/state-for.ts):
 *
 * - each team's money, all told (`funds`), is **its side's own**: anyone not on that side gets a state in which the
 *   other side holds nothing. (A player's own money is on its soldier, an owner's field: nobody else's at all.)
 *
 * The round, its clock, the rounds won, who is alive, the loss ladder (which follows from the rounds as they went)
 * and what the objective has said are everyone's: both sides' HUDs show them.
 */
import type { TeamsView } from "../teams/teams";
import { teamRelation } from "../teams/teams";
import { REL } from "../teams/types";
import type { StrikeState } from "./types";

/** The state `st` as a player of team `viewer.team` may know it (`viewer.all`: nothing is kept from it). */
export function strikeFor(st: StrikeState, viewer: { readonly team: number; readonly all: boolean }, teams: TeamsView): StrikeState {
  if (viewer.all) return st;
  const sidesWith = (team: number): boolean => team === viewer.team || teamRelation(teams, viewer.team, team) === REL.Ally;
  const hideFunds = !st.funds.every((f, team) => f === 0 || sidesWith(team));
  // As in CS, neither side sees an exact bomb countdown timer (players read remaining time from the beep tempo).
  const hideFuse = st.objective.what === "planted" && (st.objective.until >= 0 || st.objective.by >= 0);
  if (!hideFunds && !hideFuse) return st;
  return {
    ...st,
    ...(hideFunds ? { funds: st.funds.map((f, team) => (sidesWith(team) ? f : 0)) } : {}),
    ...(hideFuse ? { objective: { ...st.objective, until: -1, by: -1 } } : {}),
  };
}

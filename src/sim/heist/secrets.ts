/**
 * What each side of a heist may know of its state (`GameModeDef.project`; docs/plan principle 6: "the server only
 * sends a client what its player may know" — sim/interest/state-for.ts):
 *
 * - where and when a thief was last clearly seen, by whom, each thief's last sight, what the guards found
 *   suspicious and which of their own they found out cold are **the guards' knowledge**: anyone who is not on their side gets a state in which nobody was ever
 *   seen and nothing was found;
 * - what the thieves have to do next, how many bags they have lifted, what they have secured and whether one is
 *   leaving say what has been done behind the guards'
 *   backs (a safe opened, a bag taken): they are **the thieves' own** while the heist is on — a guard's state has the
 *   first objective and no loot — and everyone's once it is over (the result's banner counts the bags).
 *
 * The phase, the alarm's clock, the count of alarms and of clear sights, who is caught and how it ended are
 * everyone's: both sides' HUDs show them, and both sides hear the alarm.
 */
import type { TeamsView } from "../teams/teams";
import { teamRelation } from "../teams/teams";
import { REL } from "../teams/types";
import { heistOn } from "./state";
import { HEIST_OBJECTIVE, HEIST_SIDE, type HeistState } from "./types";

/** The state `st` as a player of team `viewer.team` may know it (`viewer.all`: nothing is kept from it). */
export function heistFor(st: HeistState, viewer: { readonly team: number; readonly all: boolean }, teams: TeamsView): HeistState {
  if (viewer.all) return st;
  const sidesWith = (side: number): boolean => viewer.team === side || teamRelation(teams, viewer.team, side) === REL.Ally;
  let out = st;
  if (!sidesWith(HEIST_SIDE.Guards)) out = { ...out, seenX: 0, seenY: 0, seenAt: -1, seenId: -1, seenBy: -1, sights: [], suspicions: [], found: [] };
  if (!sidesWith(HEIST_SIDE.Thieves) && heistOn(st)) out = { ...out, objective: HEIST_OBJECTIVE.Safe, loot: 0, money: 0, secured: 0, leaveAt: -1 };
  return out;
}

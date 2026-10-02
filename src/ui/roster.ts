/**
 * Bots from the sandbox panel (PLAN §4 "Sandbox panel": add or remove per
 * team, one row per team in play) through the sim's actions — `addSoldier`
 * and `removeSoldier`, dispatched (sim/actions.ts). Names and guns are the
 * team's roster (its definition's, sim/content/teams.ts: the first free
 * name, the next gun in turn), as the match recipe's own (sim/recipe.ts
 * addBots); the local player is never removed — nor the player's own
 * soldier while the AI drives it (take control: `home`, never counted a bot).
 */
import type { Dispatch } from "../sim/actions";
import { MAX_BOTS_PER_TEAM } from "../sim/recipe";
import { rosterOf } from "../sim/interest/roster";
import type { RosterRow } from "../sim/state";
import type { SimView } from "../sim/view";
import { teamDef } from "../sim/teams/teams";
import type { TeamId } from "../sim/types";

export { MAX_BOTS_PER_TEAM };

/** Bots on a team (not the player's own soldier `home`, which the AI drives while the player controls another). */
/** What the roster needs of the match: its state to read, and the way to ask it for a bot more or less (a `Sim` is one; so is the client's context). */
export interface RosterHost {
  readonly state: SimView["state"];
  dispatch: Dispatch;
}

/**
 * A team's bots: the roster's own (sim/interest/roster.ts: everyone in the match, whether or not the state holds
 * their body) — what one of them summoned is not one (sim/summons/summon.ts: it has no row).
 */
const botsOf = (sim: Pick<RosterHost, "state">, team: TeamId, home: number): RosterRow[] => rosterOf(sim.state).filter((s) => s.isBot && s.team === team && s.id !== home);

export const botCount = (sim: Pick<RosterHost, "state">, team: TeamId, home = -1): number => botsOf(sim, team, home).length;

/** Add a bot to `team` (its roster's first free name, the next gun in turn). Returns its id, or -1 at the cap (or where it is not known yet). */
export function addBot(sim: RosterHost, team: TeamId, home = -1): number {
  const n = botCount(sim, team, home);
  if (n >= MAX_BOTS_PER_TEAM) return -1;
  const { names, primaries } = teamDef(sim.state, team).roster;
  const taken = new Set(rosterOf(sim.state).map((s) => s.name));
  const name = names.find((x) => !taken.has(x)) ?? `${names[n % names.length] ?? "Bot"} ${Math.floor(n / Math.max(1, names.length)) + 2}`;
  const primary = primaries[n % Math.max(1, primaries.length)];
  return sim.dispatch({ type: "addSoldier", init: { name, team, isBot: true, ...(primary ? { primary } : {}) } }) ?? -1;
}

/** Remove the newest bot of `team` (never the player's own soldier `home`). Returns its id, or -1 when the team has none. */
export function removeBot(sim: RosterHost, team: TeamId, home = -1): number {
  const bots = botsOf(sim, team, home);
  const last = bots[bots.length - 1];
  if (!last) return -1;
  sim.dispatch({ type: "removeSoldier", id: last.id });
  return last.id;
}

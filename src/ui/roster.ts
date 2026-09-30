/**
 * Bots from the sandbox panel (PLAN §4 "Sandbox panel": add or remove per
 * team, one row per team in play) through the sim's sandbox actions —
 * `addSoldier` / `removeSoldier`, the only writes the ui may make. Names and
 * guns are the team's roster (its definition's, sim/content/teams.ts: the
 * first free name, the next gun in turn), as the game's own (client/game.ts
 * addBots); the local player is never removed — nor the player's own
 * soldier while the AI drives it (take control: `home`, never counted a bot).
 */
import { MAX_BOTS_PER_TEAM } from "../client/game";
import type { Sim } from "../sim/sim";
import { teamDef } from "../sim/teams/teams";
import type { TeamId } from "../sim/types";

export { MAX_BOTS_PER_TEAM };

/** Bots on a team (not the player's own soldier `home`, which the AI drives while the player controls another). */
export const botCount = (sim: Sim, team: TeamId, home = -1): number => sim.state.soldiers.filter((s) => s.isBot && s.team === team && s.id !== home).length;

/** Add a bot to `team` (its roster's first free name, the next gun in turn). Returns its id, or -1 at the cap. */
export function addBot(sim: Sim, team: TeamId, home = -1): number {
  const n = botCount(sim, team, home);
  if (n >= MAX_BOTS_PER_TEAM) return -1;
  const { names, primaries } = teamDef(sim.state, team).roster;
  const taken = new Set(sim.state.soldiers.map((s) => s.name));
  const name = names.find((x) => !taken.has(x)) ?? `${names[n % names.length] ?? "Bot"} ${Math.floor(n / Math.max(1, names.length)) + 2}`;
  const primary = primaries[n % Math.max(1, primaries.length)];
  return sim.addSoldier({ name, team, isBot: true, ...(primary ? { primary } : {}) }).id;
}

/** Remove the newest bot of `team` (never the player's own soldier `home`). Returns its id, or -1 when the team has none. */
export function removeBot(sim: Sim, team: TeamId, home = -1): number {
  const bots = sim.state.soldiers.filter((s) => s.isBot && s.team === team && s.id !== home);
  const last = bots[bots.length - 1];
  if (!last) return -1;
  sim.removeSoldier(last.id);
  return last.id;
}

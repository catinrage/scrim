/**
 * Strike's sides (docs/plan M6: "attackers (the Raiders) and defenders (the
 * Task Force); they swap at the half").
 *
 * A team in play is a group of players: its index never changes, so the
 * seats of a server, the roster and the rounds each team has won
 * (`teams[i].score`) stay with the people. What a team *is* — the Raiders or
 * the Task Force: its definition (its name, its look) and the map's spawn
 * group it starts at — is its side, and the two teams exchange that at the
 * half (`swapSides`). Everything that asks "which side?" asks the team's
 * spawn group (sim/strike/state.ts `sideOf`): the map's spawns, its buy
 * zones, the catalogue.
 */
import { TEAMS } from "../content";
import { validSkin } from "../skins";
import type { SimState } from "../state";

/** The two teams of a match of Strike, by index. */
const PAIR = [0, 1] as const;

/** Teams 0 and 1 exchange what they are: their definitions and their spawn groups. Everyone's skin is held to its new side's. */
export function swapSides(state: Pick<SimState, "teams" | "soldiers">): void {
  const [a, b] = [state.teams[PAIR[0]], state.teams[PAIR[1]]];
  if (!a || !b) return;
  [a.def, b.def] = [b.def, a.def];
  [a.spawns, b.spawns] = [b.spawns, a.spawns];
  for (const s of state.soldiers) {
    const team = state.teams[s.team];
    if (team) s.skin = validSkin(s.skin, TEAMS.get(team.def).skins);
  }
}

/**
 * The sides as a match begins: where the two teams stand exchanged against `teams` (the mode's own, in index order: a
 * restart in the second half keeps the state's teams as they were), they are put back.
 */
export function firstSides(state: Pick<SimState, "teams" | "soldiers">, teams: readonly string[]): void {
  const [a, b] = [state.teams[PAIR[0]], state.teams[PAIR[1]]];
  if (a && b && a.def === teams[PAIR[1]] && b.def === teams[PAIR[0]]) swapSides(state);
}

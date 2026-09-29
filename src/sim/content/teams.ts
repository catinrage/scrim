/**
 * The teams (docs/design/foundation.md §3.9, P6a): what each is — its name,
 * how many looks its soldiers wear (the client's TEAM_LOOKS dresses each),
 * the map's spawn markers it uses by default, and the sandbox roster's bots
 * (names in the order they join, primaries dealt in turn). Who fights whom
 * is the relations' (sim/teams/teams.ts). Data, so no code names a team.
 *
 * APPEND ONLY: a new team at the end.
 */
import type { TeamDef } from "../teams/types";

export const TEAM_DEFS: readonly TeamDef[] = [
  {
    id: "raiders",
    name: "Raiders",
    skins: 4,
    spawns: 0,
    roster: { names: ["Hawk", "Falcon", "Kestrel", "Merlin", "Harrier", "Osprey", "Kite", "Hobby"], primaries: ["carbine", "scattergun", "longshot"] },
  },
  {
    id: "taskforce",
    name: "Task Force",
    skins: 4,
    spawns: 1,
    roster: { names: ["Viper", "Cobra", "Jackal", "Mamba", "Hyena", "Adder", "Krait", "Taipan"], primaries: ["carbine", "longshot", "scattergun"] },
  },
];

/** The teams the sandbox plays with, in index order: team 0 the raiders (the player's), team 1 the task force. P6b's Sandbox mode takes them. */
export const SANDBOX_TEAMS: readonly string[] = ["raiders", "taskforce"];

/**
 * A third team for the N-team proofs — the unit tests and the `teams-three`
 * shot scenario (`?teams=raiders,taskforce,test-militia`) — never in the
 * sandbox. Its `test-` id keeps it out of the content hash; the client
 * dresses it (client/looks/team-looks.ts), so it draws in its own colour.
 */
export const TEST_TEAM_DEFS: readonly TeamDef[] = [
  {
    id: "test-militia",
    name: "Militia",
    skins: 4,
    spawns: 2,
    roster: { names: ["Boar", "Lynx", "Wolf", "Bison", "Stag", "Otter", "Badger", "Marten"], primaries: ["carbine", "scattergun", "longshot"] },
  },
];

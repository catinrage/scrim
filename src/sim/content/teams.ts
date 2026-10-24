/**
 * The teams (docs/design/foundation.md §3.9, P6a): what each is — its name,
 * how many looks its soldiers wear (the client's TEAM_LOOKS dresses each),
 * the map's spawn markers it uses by default, the sandbox roster's bots
 * (names in the order they join, primaries dealt in turn) and its members'
 * body (P6b: its actor, content/actors.ts). Who fights whom is the relations'
 * (sim/teams/teams.ts), which a game mode sets (sim/teams/modes.ts). Data, so
 * no code names a team.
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
    actor: "soldier",
  },
  {
    id: "taskforce",
    name: "Task Force",
    skins: 4,
    spawns: 1,
    roster: { names: ["Viper", "Cobra", "Jackal", "Mamba", "Hyena", "Adder", "Krait", "Taipan"], primaries: ["carbine", "longshot", "scattergun"] },
    actor: "soldier",
  },
  // appended (foundation P6b: the deathmatch, sim/teams/mode-dm.ts)
  {
    // Everyone for himself: the deathmatch's one team, hostile to itself. No spawn group of its own (-1): every spawn
    // point on the map is its. Its kits are both sides' (its look dresses them in its own colour).
    id: "everyone",
    name: "Free-for-all",
    skins: 8,
    spawns: -1,
    roster: { names: ["Viper", "Hawk", "Cobra", "Falcon", "Jackal", "Kestrel", "Mamba", "Merlin"], primaries: ["carbine", "scattergun", "longshot"] },
    actor: "soldier",
  },
  // appended (Heist: thieves against guards, sim/heist/, sim/teams/mode-heist.ts)
  {
    // The thieves: no weapon — a lockpick, a flashlight, one smoke (their mode's kit) —, in at the map's spawn group 0.
    // They carry no primary: the roster deals none.
    id: "thieves",
    name: "Thieves",
    skins: 2,
    spawns: 0,
    roster: { names: ["Magpie", "Ferret", "Shade", "Wren", "Moth", "Jackdaw", "Vixen", "Stoat"], primaries: [] },
    actor: "soldier",
  },
  {
    // The guards: a flashlight, a taser, keys and cuffs; they stand at the map's guard posts (their mode's), else at
    // spawn group 1.
    id: "guards",
    name: "Guards",
    skins: 2,
    spawns: 1,
    roster: { names: ["Mason", "Ortiz", "Kowalski", "Reyes", "Bishop", "Dunn", "Hale", "Novak", "Quinn"], primaries: [] },
    actor: "soldier",
  },
];

/** The heist's two sides, in index order: team 0 the thieves (the player's), team 1 the guards (sim/teams/mode-heist.ts). */
export const HEIST_TEAMS: readonly string[] = ["thieves", "guards"];

/** The teams the sandbox plays with, in index order: team 0 the raiders (the player's), team 1 the task force (sim/teams/mode-sandbox.ts). */
export const SANDBOX_TEAMS: readonly string[] = ["raiders", "taskforce"];

/**
 * A third team for the N-team proofs, never in the sandbox and not in TEAMS:
 * a unit test registers it for itself (tests/test-defs.ts), and a page opened
 * with `?testdefs` does (client/url-options.ts: the `teams-three` shot
 * scenario, `?testdefs=1&teams=raiders,taskforce,test-militia`). Its `test-`
 * id keeps it out of the content hash; the client dresses it
 * (client/looks/team-looks.ts), so it draws in its own colour.
 */
export const TEST_TEAM_DEFS: readonly TeamDef[] = [
  {
    id: "test-militia",
    name: "Militia",
    skins: 4,
    spawns: 2,
    roster: { names: ["Boar", "Lynx", "Wolf", "Bison", "Stag", "Otter", "Badger", "Marten"], primaries: ["carbine", "scattergun", "longshot"] },
    actor: "soldier",
  },
];

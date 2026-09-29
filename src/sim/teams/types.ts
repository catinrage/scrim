/**
 * The teams' shapes (foundation §3.9, P6a): a team's definition (content,
 * content/teams.ts), how two sides stand toward each other, and what takes a
 * side. The rules over them are sim/teams/teams.ts.
 */
import type { ItemId } from "../items/types";
import type { TeamId } from "../types";

/**
 * How one side stands toward another: itself (never stored: the same
 * soldier), an ally, an enemy, or neutral (later: hostages; anyone with no
 * team). `friendly` = Self or Ally, `hostile` = Enemy.
 */
export const REL = { Self: -1, Ally: 0, Enemy: 1, Neutral: 2 } as const;
export type Relation = (typeof REL)[keyof typeof REL];

/** Anything that takes a side: a soldier, a wielder, a thrown grenade's thrower (its owner's id and team). */
export interface Side {
  /** The soldier (−1: nobody, the map). */
  readonly id: number;
  /** Its team (an index into `state.teams`; NO_TEAM: none). */
  readonly team: TeamId;
}

/**
 * A team (TEAMS, content/teams.ts): what it is. Who it fights is the
 * relations', set when a sim is made (later by a game mode); how it looks is
 * the client's (TEAM_LOOKS, client/looks/team-looks.ts: colours, skins).
 */
export interface TeamDef {
  /** "raiders", "taskforce" (later "zombies", "hostages" …). */
  readonly id: string;
  /** Shown on the scoreboard, the panel, the kit picker: "Raiders". */
  readonly name: string;
  /** How many looks its soldiers wear (`Soldier.skin`: 0 .. skins − 1; its look draws each). */
  readonly skins: number;
  /** The map's spawn group it uses unless the mode says otherwise: its spawn markers' number (0 `A`, 1 `B` …). */
  readonly spawns: number;
  /** The sandbox's bots: their names in the order they join, and the primaries they carry, dealt in turn. */
  readonly roster: { readonly names: readonly string[]; readonly primaries: readonly ItemId[] };
}

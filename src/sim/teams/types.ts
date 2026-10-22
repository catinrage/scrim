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
  // appended (foundation P6b: actors)
  /** Its members' body (ACTORS, content/actors.ts): "soldier" (later "zombie", "hostage"). */
  readonly actor: ActorId;
}

// ------------------------------------------------------------------ actors (foundation P6b)

/** An actor's id: "soldier" (later "zombie", "hostage"). */
export type ActorId = string;

/**
 * How a body stands and crouches (the crouch round's numbers, sim/stance.ts):
 * its heights standing — the eye (sight, the fog of war), the chest (rounds
 * leave it and are aimed at it; what is held there), the top — and what a
 * full crouch does to them and to its speed, stride and steadiness.
 */
export interface StanceDef {
  /** Standing heights (m): the eye, the chest, the top of the body. */
  readonly eye: number;
  readonly chest: number;
  readonly top: number;
  readonly crouch: {
    /** Seconds to go all the way down, or all the way up. */
    readonly time: number;
    /** How far each height comes down in a full crouch (m). */
    readonly eyeDrop: number;
    readonly chestDrop: number;
    readonly topDrop: number;
    /** Top speed crouched, as a share of the item's run speed (walking or not). */
    readonly speed: number;
    /** Metres per footstep crouched. */
    readonly stride: number;
    /** The spread cone's base and its bloom crouched, as a share of standing. */
    readonly spread: number;
  };
}

/**
 * A body a soldier fights in (ACTORS, content/actors.ts; foundation §3.9):
 * its size, hit points, heights and speed, how it resists blows, what it may
 * carry and how its bots think. `Soldier.actor` names it ("soldier" for
 * everyone today; its team's `actor` when it joins); later a zombie is a
 * soldier whose actor is `zombie` (built-in claws, faster, more hp), a hostage
 * one whose actor is `hostage`.
 */
export interface ActorDef {
  /** Shipped actor look inherited by a data-only script variant. */
  readonly look?: string;
  readonly id: ActorId;
  readonly name: string;
  /** The body's radius (m): what walks into walls, props and dummies, what rounds and blades meet. */
  readonly radius: number;
  /**
   * Its personal space (m, from its centre): two soldiers keep at least the sum of theirs apart — walking, parting
   * (sim/separate.ts), bots steering round each other, spawning. Only between soldiers: walls, props, doorways,
   * cover, hits and bullets see `radius`.
   */
  readonly crowdRadius: number;
  /** Hit points at spawn, and what healing tops up to. */
  readonly hp: number;
  /** How it resists blows (PROFILES: "soldier"). */
  readonly profile: string;
  /** Its top speed, as a share of what the item in hand allows (1: the item's run speed). */
  readonly speed: number;
  readonly stance: StanceDef;
  /** The categories (CATEGORIES ids) it may carry (data: a zombie carries none; nothing checks it yet). */
  readonly carries: readonly string[];
  /** How its bots think (BRAINS later: "soldier" is sim/bots.ts; data until a second brain comes). */
  readonly brain: string;
  /** Hunt hostile structures that obstruct a pursuit or threaten it nearby, as well as living soldiers. */
  readonly attacksBuildings?: boolean;
  // appended (Nightfall: the Hollow — sim/nightfall/, content/nightfall.ts)
  /**
   * m: how far its own eyes make out a body the dark hides (sim/dark-sight.ts `darkReachOf`), where that is farther than
   * the night lets anyone see — the Hollow see in the dark. Absent: as far as the night lets everyone.
   */
  readonly darkSight?: number;
  /** It carries a flashlight it can switch (sim/soldier-step.ts). Absent: it does; false: it has none — F does nothing. */
  readonly flashlight?: boolean;
}

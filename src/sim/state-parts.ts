/**
 * Parts of the state's shape that stand on their own: the last blow a body
 * took, a smoke cloud and the holes carved through it, a team's sighting of
 * an enemy, a team in play, what a soldier is made from, who watches. They
 * are part of sim/state.ts (which passes them on under their names) and live
 * here only to keep that file a readable size. PLAIN DATA ONLY, as the rest
 * of the state; APPEND-ONLY fields.
 */
import type { Flood } from "./areas/flood";
import type { ItemId } from "./items/types";
import type { TeamId } from "./types";
import type { Soldier } from "./state";
import type { ScriptsPart } from "./scripts/types";
import type { SoldierTune } from "./scripts/tune";

/** The last damage a body took (death direction, damage arcs, kill feed). */
export interface HitInfo {
  attackerId: number;
  /** What dealt it: an item id or "world" (the kill feed's icon is its look's). */
  source: string;
  /** Direction the damage travelled (radians): a body falls along it. */
  angle: number;
  damage: number;
  tick: number;
  headshot: boolean;
}

/**
 * A smoke cloud as the code that reads clouds sees it (sight, carving, the eye row, the veil, the FrameBuilder, the
 * effects). Since foundation P5 a cloud is an area entity (sim/areas/types.ts `AreaEntity`, which keeps these names):
 * the world's sight blockers (`World.sightBlockers`); a cloud made by hand (tests) is one of these alone.
 */
export interface SmokeCloud {
  readonly id: number;
  x: number;
  y: number;
  /** Seconds since it started. */
  age: number;
  duration: number;
  /** Full radius once swollen (m). */
  radius: number;
  // appended (feedback: CS2-style smoke carving, sim/smoke-carve.ts)
  /** Holes bullets and blasts cleared through it, filling back in (at most CARVE.max). */
  carves: SmokeCarve[];
  // appended (fix round: the cloud drifts, sim/smoke-clouds.ts smokeDrift; x, y is its centre now)
  /** Where the canister lies, the cloud's start (absent on a cloud made by hand: its x, y at its first tick). */
  originX?: number;
  originY?: number;
  // appended (the playtest round: smoke stays out of walls, sim/areas/flood.ts)
  /** The tiles it fills, flooded from its centre (absent on a cloud made by hand: its whole disc). */
  flood?: Flood;
}

/**
 * A hole cleared through a smoke cloud (sim/smoke-carve.ts): a capsule round
 * the segment (ax, ay)–(bx, by) — a bullet's tunnel; a blast's is a disc,
 * both ends at its centre — open to `radius` when carved, closing to nothing
 * over `refill` seconds.
 */
export interface SmokeCarve {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Full radius (m) when carved. */
  radius: number;
  /** The cloud's age when it was carved, and the seconds it takes to fill back in. */
  at: number;
  refill: number;
}

/**
 * A team's knowledge of one enemy (sim/team-sight.ts). Every field is always
 * present (the state is hashed as it is written and as JSON reads it back).
 */
export interface Sighting {
  /** The team that saw it, and the enemy seen (a soldier id). */
  team: number;
  id: number;
  /** A living member of `team` sees it this tick (or it wears a `spotted` status one of them dosed). */
  seen: boolean;
  /** Where it was when last seen (m), and when (sim time, s). */
  x: number;
  y: number;
  at: number;
  /** The member who saw it then (the first in roster order). */
  by: number;
  /** The enemy's `deaths` then: a respawn is a new body the team has not seen (the record is dropped). */
  life: number;
}

/**
 * A guard noticing a soldier (`Soldier.noticedBy`; sim/guards/noticed.ts): who, and how far its meter has filled on
 * that soldier. Every field is always present.
 */
export interface Noticing {
  /** The guard (a soldier id). */
  by: number;
  /** Its notice of this soldier, 0..1 (the guard's `Soldier.notice`). */
  notice: number;
}

/** A team in play (sim/teams/teams.ts). Every field is always present. */
export interface TeamState {
  /** Its definition's id (TEAMS, content/teams.ts). */
  def: string;
  /** The map's spawn group it spawns at: the number its spawn markers (and placements' `params.team`) carry. */
  spawns: number;
  /** What it has scored (the sandbox: its members' kills of enemies, those who left included). */
  score: number;
}

/** The teams a state starts with, and their relations (sim/teams/teams.ts `versus`, `freeForAll`). */
export interface TeamSetup {
  readonly teams: readonly TeamState[];
  readonly relations: readonly number[];
}

/** What a soldier is made from (sim/state.ts `createSoldier`; a joining one: sim/actions.ts `JoinInit`). */
export interface SoldierInit {
  name: string;
  /** A team in play (an index into `SimState.teams`). */
  team: TeamId;
  isBot?: boolean;
  x: number;
  y: number;
  aim?: number;
  /** Its primary (an item id; null: none; absent: the kit's, content/kits.ts). */
  primary?: ItemId | null;
  /** Which of its team's skins it wears (sim/skins.ts; held to the team's count by the sim); absent: the classic look, or a dealt one for a bot. */
  skin?: number;
  // appended (foundation P6b)
  /** The body it fights in (ACTORS); absent: a soldier (the sim gives it its team's). */
  actor?: string;
}

// appended (Strike: the buying — sim/strike/buy.ts)
/**
 * Something a soldier bought this round (`Soldier.bought`): what a refund undoes while buy time lasts. Plain data, as
 * the rest of the state.
 */
export interface Purchase {
  /** The catalogue's entry (BUYS: its id). */
  buy: string;
  /** What was paid for it. */
  price: number;
  /** The item it put in the inventory (its uid: a gun's own, a belt's stack it added one to); -1: none — armour. */
  uid: number;
  /** The armour and the helmet it had before (an armour's refund puts them back). */
  armour: number;
  helmet: boolean;
}

/** Who watches a match, as the roster names them (`SimState.watchers`): no body, no score. */
export interface WatcherRow {
  /** Its number: under 0, and so no soldier's (the server's own for its client). */
  id: number;
  name: string;
  /** The side it watches with (a team in play), where what a watcher may know is a side's; NO_TEAM: none. */
  team: number;
}

/** A row of the public roster (sim/interest/roster.ts): a soldier's public fields — who it is, its team, its score, whether it lives. */
export type RosterRow = Pick<Soldier, "id" | "name" | "team" | "isBot" | "alive" | "kills" | "deaths" | "assists" | "skin" | "actor" | "radius" | "away">;

// appended (M10 SC2: scripts — sim/scripts/types.ts)
/**
 * Fields of the state that are kept apart from sim/state.ts (at its size): `SimState` extends this. Each is absent
 * until what it is for is there, so a state without it hashes and sends as before. APPEND-ONLY, as the rest.
 */
export interface StateExtras extends ScriptsPart {}

// appended (M10 SC3: a soldier tuned by a script — sim/scripts/tune.ts)
/** Fields of a soldier kept apart from sim/state.ts (at its size): `Soldier` extends this. Each absent until it is set. APPEND-ONLY. */
export interface SoldierExtras {
  /** How a script tuned it (sim/scripts/tune.ts); absent: as its body and kit make it. */
  tune?: SoldierTune;
  // appended (CS's `god` under sv_cheats: one player's own god mode — sim/soldier-tools.ts)
  /** Nothing hurts it (its own god mode, the console's `god`); absent: as the match's rules say. A bot's is never set. */
  god?: true;
  // appended (base war's commanders — sim/basewar/bench.ts)
  /**
   * Its body is off the field: its player commands from above, in no body (base war's, but while it possesses a unit).
   * Down in the state's terms, never back on its own, and drawn nowhere — not as a corpse either. Absent: as anyone.
   */
  offField?: true;
  // appended (the river, M16: sim/water.ts)
  /** Wading (1) or swimming (2) when in water; absent on dry land. */
  water?: number;
}

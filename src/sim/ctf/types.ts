/**
 * Capture the Flag (sim/teams/mode-ctf.ts): the shapes of the game — two teams, a flag each at its base, the enemy's
 * flag taken at its stand and carried home to one's own while one's own is there. The rules are the modules beside
 * this one (flag.ts: the flag in the world; match.ts: the clock, the captures, the end, overtime; map.ts: what a map
 * marks out for it; invariants.ts: what holds every tick; the bots' plan, bot-*.ts), and its numbers are data
 * (content/ctf.ts).
 *
 * A flag is one entity of the `flag` kind (flag.ts) for the whole match, in one of three states:
 *
 *     home ──▶ carried ──▶ (captured: home again)
 *                 │  ▲
 *                 ▼  │ (an enemy touches it)
 *              dropped ──▶ home     (its own side touches it, its clock runs out, or it lies out of reach)
 *
 * Everyone knows both flags — where each is, who carries it, how long a dropped one has before it goes home — as CS
 * shows a planted bomb (sim/interest/kinds.ts: known everywhere): the HUD and the radar mark them for both sides. The
 * carrier's body is still seen only where it is seen.
 */
import type { Entity } from "../world/entity";
import type { MatchState } from "../teams/match";

/** The mode's id (MODES, sim/teams/modes.ts). */
export const CTF_MODE = "ctf";

/** The id of the flag's entity kind (sim/world/kinds.ts). */
export const FLAG_KIND = "flag";

/** What state a flag is in. */
export const FLAG_STATE = { Home: "home", Carried: "carried", Dropped: "dropped" } as const;
export type FlagState = (typeof FLAG_STATE)[keyof typeof FLAG_STATE];

/** What happened to a flag (the `flag` event's `what`). */
export const FLAG_NEWS = { Taken: "taken", Dropped: "dropped", Returned: "returned", Captured: "captured" } as const;

/** Why a flag went home (the `flag` "returned" event's `note`). */
export const FLAG_RETURN = { Touch: "touch", Time: "time", Reach: "reach" } as const;

/**
 * One kind of flag (FLAGS, content/ctf.ts): how near a body must come to touch it, how long one dropped lies before it
 * goes home by itself, the status its carrier wears while it carries it (slower: the status's speed), and whether its
 * carrier may let go of it on purpose.
 */
export interface FlagDef {
  readonly id: string;
  /** As the HUD prints it. */
  readonly name: string;
  /** A soldier's centre this near the flag's (m), with nothing solid between, touches it: takes it, or returns it. */
  readonly touch: number;
  /** s a dropped flag lies untouched before it goes home by itself. */
  readonly returnTime: number;
  /** The status its carrier wears while it carries it (STATUSES): what slows it. */
  readonly burden: string;
  /** Its carrier may let go of it with Drop (G); false: only a death, leaving the match or a capture parts them. */
  readonly droppable: boolean;
}

/** A flag in the world (the `flag` kind, flag.ts): its header's `team` is the team it belongs to. */
export interface FlagEntity extends Entity {
  /** Its definition (FLAGS). */
  def: string;
  /** FLAG_STATE. */
  state: string;
  /** The soldier carrying it (-1: nobody). */
  carrier: number;
  /** Its stand: where it is at home, and which way it faces there (m, rad). */
  homeX: number;
  homeY: number;
  homeAngle: number;
  /** The sim time (s) it came into its state. */
  since: number;
  /** The sim time (s) a dropped one goes home by itself (-1: no clock runs). */
  until: number;
  /** Who last moved it on: its taker, whoever let it go, whoever returned it (-1: nobody, its own clock). */
  by: number;
  /** Its carrier held Drop last tick (a flag that may be let go of goes on a press, not a hold: the server's own). */
  dropHeld: boolean;
}

/** What one soldier did for its side in a match (the results' podium): flags captured, flags returned, flags taken. */
export type CtfTally = {
  id: number;
  captures: number;
  returns: number;
  takes: number;
};

/**
 * The mode's own state (`state.mode.state`): a match (sim/teams/match.ts — its phase, clock, limits and end, so every
 * reader of a match reads this one too: the results, a replay's header) and what is the flags' own. Plain JSON, every
 * field always present.
 */
export type CtfState = MatchState & {
  /** Seconds of overtime when the clock runs out level (0: none — a level clock is a draw). */
  overtime: number;
  /** The sim time (s) overtime began (-1: not in overtime): the next capture wins. */
  overtimeAt: number;
  /** Seconds the dead wait before they come back. */
  respawn: number;
  /** Captures by team (as the teams' scores hold them). */
  captures: number[];
  /** Flags returned by team (each side's own, by a touch). */
  returns: number[];
  /** What each soldier did (in the order they first did something). */
  tally: CtfTally[];
};

/** How a match of it ended (`endedBy`), beyond a match's own "score" and "time": a capture in overtime. */
export const CTF_END = { Score: "score", Time: "time", Overtime: "overtime" } as const;

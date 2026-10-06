/**
 * Nightfall: survive until dawn (sim/teams/mode-nightfall.ts). The shapes of the game: one night is one match; the
 * survivors hold out with what they carry and what the map has, and at the first minute's end one in eight of them
 * turns — the Hollow wake. A survivor who falls rises as Hollow where it fell; a Hollow that falls comes back at the
 * dark edge of the map. Dawn with a survivor alive wins for the survivors; no survivor left wins for the Hollow.
 *
 * Its rules are the modules beside this one — night.ts (the hour and the moon as the night passes), turning.ts (the
 * wake, the turning, the rise), light.ts (what light does to the Hollow, and the dark gives back), spawns.ts (where the
 * Hollow come back), result.ts (how a night ends), invariants.ts, secrets.ts, bots/ (both sides' plans over the
 * soldier brain) — and its numbers are data (content/nightfall.ts).
 *
 * Everything the mode keeps is `NightfallState` (`state.mode.state`): plain JSON, hashed and snapshotted, every field
 * always present.
 */

/** The mode's id (MODES, sim/teams/modes.ts). */
export const NIGHTFALL_MODE = "nightfall";

/** Its sides, by team index in play: the survivors (the player's side at the start) and the Hollow. */
export const NIGHTFALL_SIDE = { Survivors: 0, Hollow: 1 } as const;

/**
 * A night's phases: `evening` until the Hollow wake (the first minute: nobody has turned); `night` while it is played;
 * `over` once it is decided — play held until the next night begins.
 */
export const NIGHTFALL_PHASE = { Evening: "evening", Night: "night", Over: "over" } as const;
export type NightfallPhase = (typeof NIGHTFALL_PHASE)[keyof typeof NIGHTFALL_PHASE];

/** How a night ended: still on (""), dawn came with a survivor alive, or no survivor was left. */
export const NIGHTFALL_RESULT = { Playing: "", Dawn: "dawn", Fallen: "fallen" } as const;
export type NightfallResult = (typeof NIGHTFALL_RESULT)[keyof typeof NIGHTFALL_RESULT];

/**
 * How one became Hollow: `wake` — one of the first, picked by the dice as the Hollow wake; `risen` — a survivor who
 * fell and rose again; `joined` — one who came into the night once the Hollow were awake.
 */
export const TURN_HOW = { Wake: "wake", Risen: "risen", Joined: "joined" } as const;

/** A turning, as the night's record keeps it (the result's "who turned whom"). */
export type Turning = {
  /** Who turned (a soldier id). */
  id: number;
  /** The Hollow whose blow felled it (a soldier id; -1: nobody's — the wake, a fall, a join). */
  by: number;
  /** Sim time (s). */
  at: number;
  /** TURN_HOW. */
  how: string;
};

/**
 * One who is down and comes back when the night says: a survivor who rises as Hollow where it fell (`rise` 1, at
 * (x, y) facing `angle`), or a Hollow that comes back at the dark edge (`rise` 0; its place is chosen then).
 */
export type Waiting = {
  id: number;
  /** Sim time (s) it comes back. */
  at: number;
  rise: number;
  x: number;
  y: number;
  angle: number;
  /** Whose blow felled it (a soldier id; -1: nobody's). */
  by: number;
};

/** The night's own state (`state.mode.state`). */
export type NightfallState = {
  /** NIGHTFALL_PHASE. */
  phase: string;
  /** Nights begun since the sim was made or reset (1: the first). */
  night: number;
  /** Sim time (s) it began, and ended (-1 while it runs). */
  startedAt: number;
  endedAt: number;
  /** Its length (s): from dusk to dawn. */
  length: number;
  /** Seconds into it the Hollow wake. */
  wakeAfter: number;
  /** The hour it opens at and the hour of dawn (0..24: dawn the morning after). */
  duskHour: number;
  dawnHour: number;
  /** The moon's light at dusk and dawn, and at the night's middle (0..1): the middle is the darkest stretch. */
  moonEdge: number;
  moonMiddle: number;
  /** Seconds a fallen survivor lies before it rises; a fallen Hollow waits before it comes back. */
  riseAfter: number;
  hollowBack: number;
  /** The share of the survivors that turn as the Hollow wake (at least one). */
  wakeShare: number;
  /** Seconds from a night's end to the next night (0: none comes by itself). */
  intermission: number;
  /** The share of a full reserve a survivor's guns carry. */
  ammo: number;
  /** NIGHTFALL_RESULT, and the side that won (a team index; -1 while it runs). */
  result: string;
  winner: number;
  /** Everyone who turned this night, in order. */
  turns: Turning[];
  /** Who waits to come back, in order of when. */
  waiting: Waiting[];
  /** Survivors alive as dawn came (their ids; empty until then). */
  dawnSurvivors: number[];
  /** How many survivors and how many Hollow are in the night now (the HUD's counts; written each tick). */
  survivors: number;
  hollow: number;
};

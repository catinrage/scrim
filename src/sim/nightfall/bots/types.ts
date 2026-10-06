/**
 * Nightfall's bots (BRAINS "nightfall": sim/brains.ts — the mode names it for every bot, sim/teams/mode-nightfall.ts):
 * the shapes of what a bot's mind keeps of the night, and the numbers both sides play by. The mind is
 * `BotBrain.nightfall` — a bot's mind, the server's alone (sim/field-groups.ts: the whole of `Soldier.bot`) —, made
 * afresh as it turns and as a night begins, plain data so snapshots and hashes carry it.
 */

/** The brain the night gives its bots (sim/brains.ts BRAINS). */
export const NIGHTFALL_BRAIN_ID = "nightfall";

/** A bot's mind for the night (see the header). APPEND-ONLY: a new field at the end, with its default. */
export interface NightfallMind {
  /** The night it was made for, and the side it was made on (a turned bot's mind is made again). */
  night: number;
  side: number;
  /** Where it is bound now, and which way it watches there (m, rad; x < 0: nowhere): written as it goes, read by tests. */
  x: number;
  y: number;
  face: number;
  /** When it thinks again of where to go (sim time, s: a plan is not made every tick). */
  rethink: number;
  /** A survivor: the holdout it keeps with its side (m; x < 0: none yet) and its place round it. */
  holdX: number;
  holdY: number;
  rank: number;
  /** A survivor: the switch it goes to put the light back with (an entity id; -1: none). */
  fix: number;
  /** A survivor: when it last struck a flare (sim time, s; -1: never); a throw under way — where to (m; x < 0: none), and until when it may take (s). */
  flaredAt: number;
  flareX: number;
  flareY: number;
  flareUntil: number;
  /** A Hollow: the survivor it goes for (a soldier id; -1: none), and the dark spot it closes in from (m; x < 0: none). */
  prey: number;
  fromX: number;
  fromY: number;
  /** A Hollow: the fuse box it goes to cut (an entity id; -1: none), and when it last thought of one (s; -1: never). */
  cut: number;
  cutAt: number;
}

export function createNightfallMind(night: number, side: number): NightfallMind {
  return { night, side, x: -1, y: -1, face: 0, rethink: 0, holdX: -1, holdY: -1, rank: 0, fix: -1, flaredAt: -1, flareX: -1, flareY: -1, flareUntil: 0, prey: -1, fromX: -1, fromY: -1, cut: -1, cutAt: -1 };
}

/** The numbers both sides play by (difficulty's: sim/bot-difficulty.ts). */
export const NIGHT_BOTS = {
  /** A bot thinks again of where to go every this many seconds. */
  rethink: 2,
  /** At its place within this (m) it stands and watches. */
  at: 0.7,
  /** Its aim sweeps this far either side of the way it watches (rad), this fast (rad/s). */
  sweep: 0.5,
  sway: 0.7,
  /** Two Hollow known this near (m), seen this lately (s) — or one this near while it reloads — and it strikes its flare. */
  swarm: 9,
  swarmFresh: 1.5,
  close: 4,
  /** Never two flares from one survivor within this (s); a throw not done in `flareTime` s is given up; it lands this far toward them (m). */
  flareGap: 20,
  flareTime: 2.5,
  flareOut: 2.5,
  /** One goes to put the light back only with no Hollow seen this lately (s), the switch no farther than this (m). */
  fixCalm: 3,
  fixFar: 40,
  /** It stands this far in front of a switch to work it (m). */
  atSwitch: 0.7,
  /** A Hollow rushes a survivor reloading, or one with no friend this near (m). */
  alone: 7,
  /** A Hollow lunges straight in from this near (m), the floor clear between them. */
  lunge: 3,
  /** A Hollow closes in from a dark spot this far (m) off its prey's side, round from the others'. */
  flank: 9,
  /** A team's sighting this fresh (s) is worth going to. */
  fresh: 12,
  /** A Hollow thinks of the fuse box once every this many seconds, and goes with this chance when its prey holds out in a lamp's light. */
  cutEvery: 25,
  cutChance: 0.35,
} as const;

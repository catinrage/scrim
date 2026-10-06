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
  /** A Hollow: since when it has stalked its prey in the dark, waiting for its pack (sim time, s; -1: it is not). */
  stalk: number;
  /** A survivor: the stretch of the night its holdout was chosen for (NIGHT_BOTS.move s each; -1: none yet). */
  stretch: number;
  /** A Hollow: when its side saw the prey it goes for there (sim time, s), and the last such sighting it went to and found nobody at (-1: none). */
  preyAt: number;
  visited: number;
  /** A Hollow: where its prey was when it chose where to close in from (m). */
  preyX: number;
  preyY: number;
  /** A Hollow with no prey known: the lit place it prowls toward (an index into the map's holdouts; -1: none), and the next it tries. */
  prowl: number;
  /** A Hollow that has put a light out: the switch it waits by in the dark for whoever comes to put it back (an entity id; -1: none), and until when (s). */
  ambush: number;
  ambushUntil: number;
  /** A survivor: since when it has been near its place without getting to it (others stand there; sim time, s; -1: it is not). */
  nearSince: number;
  /** A Hollow stalking: the prey it waits for (a soldier id), where that prey was, and the spot it waits at (m; x < 0: none chosen). */
  waitFor: number;
  waitPreyX: number;
  waitPreyY: number;
  waitX: number;
  waitY: number;
  /** A Hollow: until when it tries for the dark spot it closes in from (sim time, s). */
  fromUntil: number;
  /** A Hollow stalking: when it last had its prey in sight (sim time, s). */
  stalkSeen: number;
}

export function createNightfallMind(night: number, side: number): NightfallMind {
  return { night, side, x: -1, y: -1, face: 0, rethink: 0, holdX: -1, holdY: -1, rank: 0, fix: -1, flaredAt: -1, flareX: -1, flareY: -1, flareUntil: 0, prey: -1, fromX: -1, fromY: -1, cut: -1, cutAt: -1, stalk: -1, stretch: -1, preyAt: -1, visited: -1, preyX: -1, preyY: -1, prowl: -1, ambush: -1, ambushUntil: 0, nearSince: -1, waitFor: -1, waitPreyX: -1, waitPreyY: -1, waitX: -1, waitY: -1, fromUntil: 0, stalkSeen: -1 };
}

/** The numbers both sides play by (difficulty's: sim/bot-difficulty.ts). */
export const NIGHT_BOTS = {
  /** A bot thinks again of where to go every this many seconds. */
  rethink: 2,
  /** At its place within this (m) it stands and watches; within `near` of the holdout for `settle` s and no nearer its place (others stand there), where it is will do. */
  at: 0.7,
  near: 4.5,
  settle: 3,
  /** Survivors move on to the next lit holdout every this many seconds of the night (to find more light, more room). */
  move: 70,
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
  /** A Hollow closes in from a dark spot this far (m) off its prey's side, round from the others' — chosen again once its prey is seen `reflank` m from where it was. */
  flank: 9,
  reflank: 6,
  flankMost: 12,
  /**
   * A Hollow that sees its prey in a lamp's light waits in the dark this far off (m: out of the beams' reach) for its
   * pack — `pack` of its side within `packNear` m of the prey (fewer, if its side has fewer; never one alone) — at most
   * `stalkMost` s; then they go in together.
   */
  stalkAt: 16,
  pack: 3,
  packNear: 20,
  stalkMost: 22,
  /** A stalk is over once its prey has been out of its sight this long (s): the next is a new one. */
  stalkGap: 8,
  /** A Hollow prowling the lit places has seen what is at one from this near (m), and goes on to the next. */
  prowlNear: 9,
  /** A Hollow shot at by one it does not see goes the way the blow came, while it is this fresh (s), this far along it (m). */
  blowFresh: 2,
  blowAlong: 15,
  /** A team's sighting this fresh (s) is worth going to: where its side last saw a survivor. */
  remembered: 90,
  /** A Hollow this near a burning flare's light (m past its reach), the flare between it and where it goes, waits there. */
  flareEdge: 2,
  /** A Hollow that has put a light out waits by the switch in the dark this long (s), this far from it (m), for whoever comes to put it back. */
  ambush: 25,
  ambushAt: 5,
  /** A Hollow thinks of the power once every this many seconds (its difficulty's `cut`: the chance it goes, when its prey holds out in a lamp's light). */
  cutEvery: 15,
} as const;

/**
 * Capture the Flag's bots (sim/ctf/bot-brain.ts): the shapes of what a bot's mind keeps of the flags, and the numbers it
 * plays them by. The mind is `BotBrain.ctf` — a bot's mind, the server's alone (sim/field-groups.ts: the whole of
 * `Soldier.bot`) —, made afresh each life (a respawn gives every bot a fresh brain), plain data so snapshots and hashes
 * carry it.
 *
 * Roles (ROLE): a bot **attacks** (goes for the enemy's flag) or **defends** (holds near its own and chases whoever
 * takes it). A new mind takes the role its team lacks (CTF_BOTS.defend: the share of a team that defends), so roles
 * hold from one life to the next. On top of its role, what it does now (`task`, TASK) follows the flags: whoever
 * carries the enemy's runs it home; one attacker escorts it; whoever is near its own flag lying returns it.
 */

/** The brain Capture the Flag gives its bots (sim/brains.ts BRAINS). */
export const CTF_BRAIN_ID = "ctf";

export const ROLE = { Attack: "attack", Defend: "defend" } as const;

/** What a bot is doing for the flags now (its mind's `task`: read by tests, and by its team mates — who escorts). */
export const TASK = {
  Attack: "attack",
  Defend: "defend",
  Carry: "carry",
  Wait: "wait",
  Escort: "escort",
  Return: "return",
  Hunt: "hunt",
} as const;

/** A bot's mind for the flags, this life (see the header). APPEND-ONLY: a new field at the end, with its default. */
export interface CtfMind {
  /** The match it was made for. */
  match: number;
  /** ROLE. */
  role: string;
  /** TASK: what it did last tick. */
  task: string;
  /** The way point its run goes by (an index into the map's route points; -1: none — the straight way), and whether it has been by it. */
  via: number;
  viaDone: boolean;
  /** Where it heads or holds now (m), and which way it watches there (rad): written as it goes, read by tests. */
  x: number;
  y: number;
  face: number;
  /** The leg of a long walk it is on (m: a point down the way, sim/ctf/ways.ts `legToward`; x < 0: none). */
  legX: number;
  legY: number;
  /** The defender's spot round its flag (an index; -1: none chosen yet), and how many spots it has given up on. */
  spot: number;
  skip: number;
  /** The run its way point is for (a TASK: "attack", "carry"; "": none drawn yet). */
  viaRun: string;
  /** News it has yet to act on: the task the flags call it to (""; none), and the sim time it acts (s: its difficulty's `decide`). */
  next: string;
  nextAt: number;
  /** Its attack's wait outside the enemy's base for a team mate: the sim time it began (s; STAGE.None: not waiting yet; STAGE.Gone: it went in). */
  stagedAt: number;
}

/** A mind's `stagedAt` beside a time: not waiting yet, and gone in. */
export const STAGE = { None: -1, Gone: -2 } as const;

export function createCtfMind(match: number, role: string): CtfMind {
  const task = role === ROLE.Defend ? TASK.Defend : TASK.Attack;
  return { match, role, task, via: -1, viaDone: false, x: -1, y: -1, face: 0, legX: -1, legY: -1, spot: -1, skip: 0, viaRun: "", next: "", nextAt: 0, stagedAt: STAGE.None };
}

/** The numbers Capture the Flag's bots play by (how well they fight is their difficulty's: sim/bot-difficulty.ts). */
export const CTF_BOTS = {
  /** The share of a team (players too) whose bots defend, and the fewest defenders of a team of two or more bots. */
  defend: 0.25,
  fewestDefenders: 1,
  /** A run goes by a way point with this chance (else the straight way), one whose detour is at most this share of the straight way. */
  viaChance: 0.75,
  viaDetour: 0.6,
  /** A way point nearer than this (m, by the way) to either base is no way point: it is the base. */
  viaClear: 12,
  /** A way point is passed within this (m). */
  viaNear: 3,
  /** The carrier's way home avoids where its team saw enemies in the last `dangerFresh` s within `dangerNear` m: each costs this many metres. */
  dangerFresh: 6,
  dangerNear: 12,
  dangerCost: 30,
  /** A long walk goes a leg at a time this long (m), the next taken when it is within `legNext` m of this one's end. */
  leg: 22,
  legNext: 4,
  /** A flag of its own lying within this (m, by the way) calls a bot to return it — and the nearest two of its team, wherever they are. */
  returnNear: 28,
  returners: 2,
  /** One attacker escorts its team's carrier: it keeps this far behind him (m), and closes in past `escortFar`. */
  escortGap: 3.5,
  escortFar: 7,
  /** Defenders hold spots this far round their stand (m), facing out; a spot is held within `slack` m. */
  guard: [3, 7] as readonly [number, number],
  guardSpots: 8,
  slack: 0.9,
  /** Holding a spot, it sweeps its watch this far each way (rad), this fast (rad/s). */
  sweep: 0.55,
  sway: 0.6,
  /** With its own flag taken, the carrier waits this far inside its base (m from the stand), watching the way in. */
  waitNear: 2,
  /** With its own flag taken, this share of its attackers turns to hunt the taker (all of them when its team holds the enemy's flag). */
  hunt: 0.5,
  /** An attack waits this far (m, by the way) from the enemy's stand for `group` of its team there, at the most `stageWait` s; then it goes in. */
  stage: 16,
  group: 2,
  stageWait: 6,
  /** A base is held when the team saw an enemy within `heldNear` m of its flag in the last `heldFresh` s. */
  heldNear: 14,
  heldFresh: 8,
  /** A sound farther than this (m) from where it is going is not worth looking into (a carrier, a returner: never). */
  leash: 14,
} as const;

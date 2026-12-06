/**
 * Heist (docs/plan M14): the shapes of the no-weapon game — thieves against
 * guards at night. The mode is sim/teams/mode-heist.ts; its rules are the
 * modules beside this one (alarm.ts: the phases, the alarm's clock and what
 * the guards report; score.ts: how it ends and what it is worth), and its
 * objects are entity kinds with definitions in content (content/heist.ts):
 * the safe (safe.ts), the loot (loot.ts), the cuffs (cuffs.ts).
 *
 * Everything the mode keeps is `HeistState` (`state.mode.state`): plain JSON,
 * hashed and snapshotted, every field always present.
 */
import type { StatusId } from "../items/types";
import type { Entity } from "../world/entity";

/** The mode's id (MODES, sim/teams/modes.ts). */
export const HEIST_MODE = "heist";

/** The heist's sides, by team index in play: the thieves (the player's side) and the guards. */
export const HEIST_SIDE = { Thieves: 0, Guards: 1 } as const;

/**
 * The heist's phases: `stealth` until a guard clearly sees a thief; `alarm` while the alarm's clock runs (each new
 * clear sight starts it again); `caution` once an alarm has run out — the guards stay wary for the rest of the night,
 * and the next clear sight raises the alarm again.
 */
export const HEIST_PHASE = { Stealth: "stealth", Alarm: "alarm", Caution: "caution" } as const;
export type HeistPhase = (typeof HEIST_PHASE)[keyof typeof HEIST_PHASE];

/**
 * What the thieves have to do next: work the safe's lock; take the loot that lies out of it (or where it was dropped);
 * carry it to a way out.
 */
export const HEIST_OBJECTIVE = { Safe: "safe", Loot: "loot", Out: "out" } as const;
export type HeistObjective = (typeof HEIST_OBJECTIVE)[keyof typeof HEIST_OBJECTIVE];

/** How a heist stands: still on, won (a thief got out with the loot), lost (every thief is caught), lost to the police (they came: police.ts). */
export const HEIST_RESULT = { Playing: "", Won: "won", Lost: "lost", Police: "police" } as const;
export type HeistResult = (typeof HEIST_RESULT)[keyof typeof HEIST_RESULT];

/** Something a guard found suspicious (alarm.ts `reportSuspicion`): where, when, who, and what it was. */
export type Suspicion = {
  x: number;
  y: number;
  /** Sim time (s). */
  at: number;
  /** The guard who noticed it. */
  by: number;
  /** What it was: "noise", "glimpse", "dark" (a lamp gone out), "door", "safe" … — the brain's word, shown and logged as it is. */
  why: string;
};

/** When a thief was last clearly seen: what makes the next report of it a new sight or the same one going on. */
export type Sight = {
  /** The thief (a soldier id). */
  id: number;
  /** Sim time (s) of the last report of it. */
  at: number;
};

/** The heist's own state (`state.mode.state`). */
export type HeistState = {
  /** HEIST_PHASE. */
  phase: string;
  /** Sim time (s) the alarm runs out (-1: none is on). */
  alarmUntil: number;
  /** How long an alarm lasts from the last clear sight (s): the mode's `alarmTime` option. */
  alarmTime: number;
  /** HEIST_OBJECTIVE: what the thieves have to do next, as the world stands (the HUD's objective line). */
  objective: string;
  /** HEIST_RESULT: "" while it is on. */
  result: string;
  /** Sim time (s) it began, and ended (-1 while it is on). */
  startedAt: number;
  endedAt: number;
  /** The score: bags of loot lifted, alarms raised, times a thief was clearly seen (a new sight each) — and, at the end, its stars (0..3). */
  loot: number;
  alarms: number;
  seen: number;
  stars: number;
  /** The thieves caught, in the order they were (soldier ids): out of play for the rest of it. */
  caught: number[];
  /** The thief who got out with the loot (a soldier id; -1: nobody yet). */
  winner: number;
  /**
   * Where a thief was last clearly seen (m), when (s; -1: never), which thief and by which guard (-1): where an
   * alarm sends the guards.
   */
  seenX: number;
  seenY: number;
  seenAt: number;
  seenId: number;
  seenBy: number;
  /** Each thief's last clear sight, in the order they were first seen. */
  sights: Sight[];
  /** What the guards found suspicious lately, oldest first (at most ALARM.suspicions: alarm.ts). */
  suspicions: Suspicion[];
  /** The ways out: the extraction zones' entity ids (areas of the map's `extraction` placements), in the map's order. */
  zones: number[];
  /** The guards think (1) or stand at their posts (0): the mode's `guardsAi` option. */
  guardsAi: number;
  // appended (Heist's takedowns: content/sap.ts)
  /** The guards found out cold (soldier ids), in the order they were: each raised the alarm once (alarm.ts `reportBody`). */
  found: number[];
  // appended (Heist: loot all over the depot, scored in money — score.ts)
  /** What has been carried out ($) and how many pieces: a piece of loot taken to a way out is secured there, and gone. */
  money: number;
  secured: number;
  /** Since when (sim time, s) a thief has stood in a way out empty-handed with something secured (-1: nobody does): LEAVE s of it, they are away. */
  leaveAt: number;
  // appended (Heist: the alarm as a chase — police.ts)
  /** Sim time (s) the police come (-1: nobody has called them): the first alarm calls them, `policeTime` s off. */
  policeAt: number;
  /** How long the police take to come (s; 0: they never do): the mode's `policeTime` option. */
  policeTime: number;
  /** The doors the alarm locks down (entity ids) that are not locked yet; each is locked once, and a pick may open it again. */
  lockdown: number[];
  // appended (Heist security pass, M14: sweeping security cameras — sim/heist/security.ts)
  /** Mounted security cameras covering key corridors and approaches; power down when the fuse box is pulled. */
  cameras: SecurityCamera[];
};

/** A mounted security camera in Heist (`HeistState.cameras`, sim/heist/security.ts). */
export type SecurityCamera = {
  /** Camera index (1..n, in placement order). */
  id: number;
  x: number;
  y: number;
  z: number;
  /** Base mount facing (rad). */
  angle: number;
  /** Current sweeping yaw (rad). */
  yaw: number;
  /** Half-angle of the vision cone (rad). */
  arc: number;
  /** Detection reach (m). */
  range: number;
  /** Sweep half-amplitude (rad). */
  sweep: number;
  /** Full sweep period (s). */
  period: number;
  /** Current sweep oscillator phase (rad, 0..2π). */
  phase: number;
  /** False when the fuse box has cut power (`LAMP.Cut`). */
  powered: boolean;
  /** Current lock-on progress (0..1) while a thief lingers in the beam. */
  lock: number;
  /** Thief soldier id currently in the beam (-1: none). */
  target: number;
  /** Whether a suspicion warning was already sent in this detection cycle. */
  warned: boolean;
};

// ------------------------------------------------------------------ definitions (content/heist.ts)

/** A safe (SAFES): how long its lock holds out against which tool, and what it holds. */
export interface SafeDef {
  readonly id: string;
  /** Shown on the HUD: "Safe". */
  readonly name: string;
  /** s its lock takes, E held, with the tool. */
  readonly time: number;
  /** The tag of the item that opens it (a carried item's `tags`: "lockpick"). */
  readonly tool: string;
  /** m: the circle it takes up on the floor (soldiers walk round it). */
  readonly radius: number;
  /** What it holds (LOOTS): in its mouth, to be taken, once its door stands open. */
  readonly loot: string;
  /** m its door is heard from as its lock gives and its bolts draw back (a clunk; 0: silent). */
  readonly noise: number;
}

/** Loot (LOOTS): a bag a thief carries out. */
export interface LootDef {
  readonly id: string;
  /** Shown on the HUD: "Loot". */
  readonly name: string;
  /** The status its carrier wears while it carries it (STATUSES: "laden" — slower). */
  readonly burden: StatusId;
  /** m its carrier is heard from, running under it (a step alone: 9 — sim/bot-senses.ts SENSES.hearStep; 0: no farther). */
  readonly noise: number;
  /** s between two of those noises at the least: it is heard now and then as he runs, not at every step. */
  readonly noiseGap: number;
  /** The statuses that make its carrier let go of it (caught: "cuffed"). */
  readonly dropsOn: readonly StatusId[];
  /** What it is worth on the score (bags: 1). */
  readonly value: number;
  // appended (Heist: loot all over the depot, scored in money — score.ts)
  /** What it is worth carried out ($; absent: nothing). */
  readonly money?: number;
}

// ------------------------------------------------------------------ entities

/** A safe in the world (the `safe` kind, safe.ts). */
export interface SafeEntity extends Entity {
  /** Its definition (SAFES). */
  def: string;
  /** Its door stands open (its lock gave). */
  open: boolean;
  /** Who opened it (a soldier id; -1: nobody yet). */
  by: number;
  /** Sim time (s) it opened (-1: shut): its door swings from then. */
  openedAt: number;
}

/** Loot in the world (the `loot` kind, loot.ts): lying where it was put, or carried — then it is where its carrier is. */
export interface LootEntity extends Entity {
  /** Its definition (LOOTS). */
  def: string;
  /** Who carries it (a soldier id; -1: it lies in its safe's mouth, or on the floor). */
  carrier: number;
  /** The safe that held it (an entity id; -1: none): until it is first lifted it lies in that safe's mouth. */
  safe: number;
  /** It has been lifted once (the score counts a bag the first time). */
  taken: boolean;
  /** Its carrier held Drop on the last tick (the press is the edge), and the foot it stood on (a step is the change). */
  dropHeld: boolean;
  foot: number;
  /** Running under it is not heard again before this time (s): its definition's `noiseGap` after the last time it was. */
  quietUntil: number;
}

/** Cuffs locked on a soldier (the `cuffs` kind, cuffs.ts): they are where he is. */
export interface CuffsEntity extends Entity {
  /** The item they are (ITEMS: "cuffs" — its look). */
  item: string;
  /**
   * Whom they hold (a soldier id), and the status that holds him (STATUSES: "cuffed"). (Not `status`: an entity's
   * `status` is a list of the statuses it bears itself, sim/damage/status-phase.ts.)
   */
  on: number;
  holds: StatusId;
}

/** A breakable glass window on a sill tile (the `window` kind, sim/heist/security.ts). */
export interface WindowEntity extends Entity {
  /** The tile coordinates of its sill. */
  tx: number;
  ty: number;
  /** True once shattered (its tile becomes open floor strewn with rubble). */
  broken: boolean;
  /** Remaining glass hit points (0 once broken). */
  hp: number;
  /** Who broke it (soldier id; -1 while intact). */
  by: number;
}

/**
 * A game of rounds, whatever the game (the base of Elimination, Strike, Wildcard): the shapes of its round machine
 * (sim/rounds/machine.ts). Two or more teams play rounds with no coming back inside one:
 *
 *     freeze ──▶ live ──▶ over ──▶ freeze (the next round) … ──▶ end
 *
 * What a child game adds — an economy, sides that swap at the half, an objective that holds the clock — it adds
 * through its `RoundSpec`: the machine asks it at the points a round turns, and knows nothing of bombs or money.
 *
 * Everything the machine keeps is in the mode's state (`RoundsState`, `state.mode.state`): plain JSON, hashed and
 * snapshotted, every field always present. A child's state is a `RoundsState` with fields of its own.
 */
import type { SimContext } from "../context";
import type { GameModeDef, ModeOptions } from "../teams/mode-registry";

/**
 * A round's phases: `freeze` (everyone stands where it was put), `live` (the round is played), `over` (it is won, or
 * drawn: the result shown, play goes on, nothing scores) — then the next round's freeze; and `end`: the match is
 * over, play held.
 */
export const ROUND_PHASE = { Freeze: "freeze", Live: "live", Over: "over", End: "end" } as const;
export type RoundPhase = (typeof ROUND_PHASE)[keyof typeof ROUND_PHASE];

/** Why a round ended, as the machine itself says it; a child (an objective, a script) says its own word. */
export const ROUND_REASON = { Eliminated: "eliminated", Time: "time" } as const;

/** Why a match ended: a team won the rounds that win it, or every round was played. */
export const ROUNDS_END = { Score: "score", Rounds: "rounds" } as const;

/** A round as it went (`RoundsState.history`): who won it (-1: a draw), and why. A child may say more of it (Strike: the side). */
export type RoundResult = {
  team: number;
  reason: string;
};

/** The state of a game of rounds (`state.mode.state`); a child's has fields of its own besides. */
export type RoundsState = {
  /** ROUND_PHASE. */
  phase: string;
  /** The round being played (1: the first). */
  round: number;
  /** Sim time (s) the phase began, and ends by the clock (-1: no clock ends it — a round with no time, the match's end). */
  phaseAt: number;
  phaseEnds: number;
  // ---- the knobs (the mode's options)
  /** The rounds that win the match (0: none do), and the most that are played (0: no end). */
  scoreLimit: number;
  rounds: number;
  /** Seconds of a round's freeze, of its play (0: no clock), and of its end. */
  freezeTime: number;
  roundTime: number;
  overTime: number;
  // ---- how it stands
  /** The rounds played, in order. */
  history: RoundResult[];
  /** The round just ended: the team that won it (-1 while one is played, and for a draw), and why ("" while one is played). */
  winner: number;
  reason: string;
  /** The match's end: the team that won it (-1 while it is played, and for a draw), and why (ROUNDS_END; "" while it is played). */
  champion: number;
  endedBy: string;
};

/** A round's result as a judge gives it: the team that has it (-1: a draw), and why. */
export interface RoundCall {
  readonly team: number;
  readonly reason: string;
}

/** What the machine says besides what happened (its spec's `announce`): every part optional (nobody: -1; no number: 0; no word: ""). */
export interface RoundNews {
  readonly team?: number;
  readonly by?: number;
  readonly value?: number;
  readonly note?: string;
}

/**
 * A game of rounds: how the machine turns for it. Every part but `announce` and `knobs` has a default — the base
 * game's (sim/rounds/base.ts: Elimination).
 */
export interface RoundSpec<S extends RoundsState = RoundsState> {
  /** Its knobs as the mode's options make them (read again as each round comes: a knob changed in play). */
  knobs(o: ModeOptions): Partial<S>;
  /**
   * Say what happened: "freeze" (`value` the seconds until live), "live" (`value` the round's seconds; 0: none), "won"
   * (`team` won it — -1: drawn —, `note` why, `by` whoever did it, `value` the rounds that team has now), "match"
   * (`team` won the match, -1: a draw; `note` why; `value` its rounds); a child says more of its own.
   */
  announce(ctx: SimContext, st: Readonly<S>, what: string, news?: RoundNews): void;
  /** Can a round be drawn (a team -1)? Absent: it can. */
  readonly draws?: boolean;
  /** A new round's freeze begins (its clocks set): everyone back at the spawns. `fresh`: nobody keeps anything. */
  begin(ctx: SimContext, st: S, fresh: boolean): void;
  /** Each tick of a freeze, before its clock is read. */
  freezing?(ctx: SimContext, st: S): void;
  /** A live round as the tick left it: its result, or null — it plays on. */
  judge(ctx: SimContext, st: S): RoundCall | null;
  /** A round's result, as its history keeps it (absent: `{ team, reason }`). */
  result?(ctx: SimContext, st: S, team: number, reason: string): RoundResult;
  /** A round was won (its round counted): what else comes of it — the pay. */
  won?(ctx: SimContext, st: S, team: number, reason: string): void;
  /** Between round `last` and the next (`st.round` already the next): what changes — the half's swap. True: the next starts fresh. */
  between?(ctx: SimContext, st: S, last: number): boolean;
  /** The match is over (its champion set), before it is said: what goes with it. */
  ended?(ctx: SimContext, st: S): void;
}

/** A mode of rounds: a mode whose state is a `RoundsState`, with the spec its machine turns by (`GameModeDef.rounds`). */
export type RoundsMode<S extends RoundsState = RoundsState> = GameModeDef<S> & { readonly rounds: RoundSpec<S> };

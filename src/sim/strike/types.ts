/**
 * Strike (docs/plan M6): the shapes of the game of rounds — attackers against
 * defenders, five a side, no respawn inside a round, money earned and spent.
 * The mode is sim/teams/mode-strike.ts; its rules are the modules beside this
 * one (round.ts: the round machine; sides.ts: who attacks, and the half's
 * swap; reset.ts: a new round; economy.ts: what is paid; buy.ts: what is
 * bought and given back; objective.ts: how an objective — the bomb, another
 * agent's — says its word; bots.ts: the bots' buying), and its numbers are
 * data (content/strike.ts, content/strike-catalogue.ts).
 *
 * Everything the mode keeps is `StrikeState` (`state.mode.state`): plain
 * JSON, hashed and snapshotted, every field always present. A soldier's own
 * part — its money, what it bought this round, its helmet — is on the soldier
 * (sim/state.ts: `money`, `bought`, `helmet`), where the field groups keep it
 * its own.
 */
import { ROUND_PHASE, ROUND_REASON, ROUNDS_END } from "../rounds/types";

export { otherSide, STRIKE_SIDE, STRIKE_SIDE_SIZE, type StrikeSide } from "./map";

/** The mode's ids (MODES, sim/teams/modes.ts): the competitive game, and the same with the sandbox's tools (docs/plan D22). */
export const STRIKE_MODE = "strike";
export const STRIKE_PRACTICE_MODE = "strike-practice";

/**
 * A round's phases (the round machine's: sim/rounds/types.ts — Strike is a game of rounds): `freeze` (everyone stands where it was put, and may buy), `live` (the round is played), `over` (it
 * is won: the winner shown, play goes on, nothing scores) — then the next round's freeze; and `end`: the match is
 * over, play held.
 */
export const STRIKE_PHASE = ROUND_PHASE;
export type StrikePhase = (typeof STRIKE_PHASE)[keyof typeof STRIKE_PHASE];

/** Why a round ended, as the round machine itself says it; an objective says its own word ("exploded", "defused" …). */
export const STRIKE_REASON = ROUND_REASON;

/** Why a match ended: a side won the rounds that win it, or every round was played. */
export const STRIKE_END = ROUNDS_END;

/** A round as it went (`StrikeState.history`): who won it, playing which side, and why. */
export type RoundResult = {
  /** The team that won it (an index into `state.teams`). */
  team: number;
  /** The side it played then (STRIKE_SIDE). */
  side: number;
  /** STRIKE_REASON, or an objective's word. */
  reason: string;
};

/**
 * What an objective has said (sim/strike/objective.ts): `side` the side it is live for (STRIKE_SIDE; -1: none is
 * live), `what` it is ("planted"; "": none), `by` who made it so (a soldier's id; -1), `since` and `until` the sim
 * time (s) it went live and runs out by its own clock (-1: none).
 */
export type ObjectiveWord = {
  side: number;
  what: string;
  by: number;
  since: number;
  until: number;
};

/** The mode's own state (`state.mode.state`). */
export type StrikeState = {
  /** STRIKE_PHASE. */
  phase: string;
  /** The round being played (1: the first). */
  round: number;
  /** Sim time (s) the phase began, and ends by the clock (-1: no clock ends it — a practice round, a round an objective holds, the match's end). */
  phaseAt: number;
  phaseEnds: number;
  /** Sim time (s) until which this round's buying lasts (-1: all round). */
  buyUntil: number;
  /** The half being played (1, 2): the sides swap between them. */
  half: number;
  // ---- the knobs (the mode's options: content/strike.ts STRIKE_OPTIONS)
  /** The rounds that win the match, and the most that are played (the half is half of them). */
  scoreLimit: number;
  rounds: number;
  /** Seconds of a round's freeze, of its play (0: no clock), of its end, and of buying from the moment it goes live (0: all round). */
  freezeTime: number;
  roundTime: number;
  overTime: number;
  buyTime: number;
  /** What everyone starts a half with, and the most anyone holds. */
  startMoney: number;
  maxMoney: number;
  /** 1: money does not run out (practice: a purchase costs nothing) — 0: it does. */
  freeMoney: number;
  /** 1: bought anywhere — 0: only in a buy zone of one's side. */
  buyAnywhere: number;
  // ---- how it stands
  /** Each team's losses in a row, as the loss ladder counts them (0 .. its last rung), by team. */
  losses: number[];
  /** Each team's money, all told, by team: its side's own to know (sim/strike/secrets.ts). */
  funds: number[];
  /** The rounds played, in order. */
  history: RoundResult[];
  /** The round just won: by which team (-1 while one is played), and why ("" while one is played). */
  winner: number;
  reason: string;
  /** What the objective has said this round. */
  objective: ObjectiveWord;
  /** The match's end: the team that won it (-1 while it is played, and for a draw), and why (STRIKE_END; "" while it is played). */
  champion: number;
  endedBy: string;
  /** The bots have bought this round (1), or not yet (0): sim/strike/bots.ts. */
  botsBought: number;
};

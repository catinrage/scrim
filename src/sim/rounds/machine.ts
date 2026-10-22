/**
 * The round machine of every game of rounds (sim/rounds/types.ts): a round's phases on the sim's clock, how a round
 * and the match end. What a game adds is its spec's (`RoundSpec`): the machine asks it as a round turns.
 *
 * - **freeze**: everyone at its spawns, standing by (`spec.begin`); after `freezeTime` the round goes live.
 * - **live**: the round is played; the spec's `judge` says when it is over and for whom (the base game's: the last
 *   team with anyone alive — sim/rounds/base.ts).
 * - **over**: the result is in the state and said ("won"), the winner's round counted (`teams[i].score`); play goes
 *   on for `overTime`, and nothing scores. Then the match is over — a team has the rounds that win it, or every
 *   round was played (level: a draw) —, or the next round begins (`spec.between` first: a half's swap).
 * - **end**: the match is over ("match", `mode` "end"): play is held until whoever hosts it starts another.
 *
 * Each turn asks the `roundPhase` and `matchEnd` hooks (sim/hooks/match.ts) as it comes. Everything is the state's
 * and sim time: a match replays exactly, and a snapshot taken at any tick plays on to the same end.
 */
import type { SimContext } from "../context";
import { askMatchEnd, askRound } from "../hooks/match";
import { score } from "../teams/teams";
import { standUp } from "./standby";
import { ROUND_PHASE, ROUNDS_END, type RoundSpec, type RoundsState } from "./types";

/** A clock's end is met a hair early: the sim's time is a count of ticks, a knob any number. */
const EPSILON = 1e-9;

/** Has the phase's clock run out (false for a phase no clock ends)? */
export const phaseDue = (now: number, st: Readonly<RoundsState>): boolean => st.phaseEnds >= 0 && now >= st.phaseEnds - EPSILON;

/** The machine's own part of a match's state as it begins: the first round's freeze. */
export function firstRound(now: number, freezeTime: number): Pick<RoundsState, "phase" | "round" | "phaseAt" | "phaseEnds"> {
  return { phase: ROUND_PHASE.Freeze, round: 1, phaseAt: now, phaseEnds: now + freezeTime };
}

/** The round's freeze begins: its clocks, no result yet, and everyone back at its spawns (`fresh`: with nothing kept). */
export function beginRound<S extends RoundsState>(ctx: SimContext, st: S, spec: RoundSpec<S>, fresh: boolean): void {
  const now = ctx.state.time;
  st.phase = ROUND_PHASE.Freeze;
  st.phaseAt = now;
  st.phaseEnds = now + st.freezeTime;
  st.winner = -1;
  st.reason = "";
  spec.begin(ctx, st, fresh);
  spec.announce(ctx, st, "freeze", { value: st.freezeTime });
}

/** The freeze is over: the round is on, its clock running (none where the round has no time). */
export function goLive<S extends RoundsState>(ctx: SimContext, st: S, spec: RoundSpec<S>): void {
  // Its hooks may hold the freeze (sim/hooks/match.ts).
  if (!askRound(ctx, ctx.hooks.roundPhase, st.round, ROUND_PHASE.Freeze, ROUND_PHASE.Live)) return;
  const now = ctx.state.time;
  st.phase = ROUND_PHASE.Live;
  st.phaseAt = now;
  st.phaseEnds = st.roundTime > 0 ? now + st.roundTime : -1;
  standUp(ctx);
  spec.announce(ctx, st, "live", { value: st.roundTime });
}

/** Can the round machine of `spec` end a round for `team` (a team in play; -1, a draw, where the game has draws)? */
export const endsFor = (ctx: SimContext, spec: Pick<RoundSpec, "draws">, team: number): boolean => (team === -1 ? spec.draws !== false : ctx.state.teams[team] !== undefined);

/**
 * The round is over: team `winner` won it (-1: a draw), for `why` (`by`: whoever did it). Its round is counted, the
 * spec's `won` follows, and play goes on for the round's end. Nothing unless a round is live.
 */
export function endRound<S extends RoundsState>(ctx: SimContext, st: S, spec: RoundSpec<S>, winner: number, why: string, by = -1): void {
  if (st.phase !== ROUND_PHASE.Live || !endsFor(ctx, spec, winner)) return;
  // Its hooks may give it to another team, or play it on (sim/hooks/match.ts).
  const asked = askRound(ctx, ctx.hooks.roundPhase, st.round, ROUND_PHASE.Live, ROUND_PHASE.Over, winner, why);
  if (!asked) return;
  const { winner: team, reason } = asked;
  const now = ctx.state.time;
  st.phase = ROUND_PHASE.Over;
  st.phaseAt = now;
  st.phaseEnds = now + st.overTime;
  st.winner = team;
  st.reason = reason;
  if (team >= 0) score(ctx.state, team, 1, ctx);
  st.history.push(spec.result?.(ctx, st, team, reason) ?? { team, reason });
  if (team >= 0) spec.won?.(ctx, st, team, reason);
  spec.announce(ctx, st, "won", { team, by, value: team >= 0 ? ctx.state.teams[team]!.score : 0, note: reason });
}

/** The match is over: team `leader` won it (-1: a draw), for `why`. Play is held from now. (Its hooks may say otherwise: false.) */
export function endRounds<S extends RoundsState>(ctx: SimContext, st: S, spec: RoundSpec<S>, leader: number, why: string): boolean {
  // Its hooks may name another winner, or play on: the next round (sim/hooks/match.ts).
  const team = askMatchEnd(ctx, ctx.hooks.matchEnd, leader, why);
  if (team === null) return false;
  st.phase = ROUND_PHASE.End;
  st.phaseAt = ctx.state.time;
  st.phaseEnds = -1;
  st.champion = team;
  st.endedBy = why;
  spec.ended?.(ctx, st);
  spec.announce(ctx, st, "match", { team, value: team >= 0 ? ctx.state.teams[team]!.score : 0, note: why });
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "end", winner: team, match: 1 });
  return true;
}

/** The round's end has run: the match is over, or the next round begins (`spec.between` first). */
export function afterRound<S extends RoundsState>(ctx: SimContext, st: S, spec: RoundSpec<S>): void {
  // The knobs as the match has them now: what was changed in play is taken here, as the next round comes.
  if (ctx.modeOptions) Object.assign(st, spec.knobs(ctx.modeOptions));
  const teams = ctx.state.teams;
  let leader = -1;
  let tied = false;
  teams.forEach((t, i) => {
    if (leader < 0 || t.score > teams[leader]!.score) {
      leader = i;
      tied = false;
    } else if (t.score === teams[leader]!.score) tied = true;
  });
  if (st.scoreLimit > 0 && leader >= 0 && teams[leader]!.score >= st.scoreLimit && endRounds(ctx, st, spec, leader, ROUNDS_END.Score)) return;
  if (st.rounds > 0 && st.round >= st.rounds && endRounds(ctx, st, spec, tied ? -1 : leader, ROUNDS_END.Rounds)) return;
  // Its hooks may let the round's end last (sim/hooks/match.ts).
  if (!askRound(ctx, ctx.hooks.roundPhase, st.round, ROUND_PHASE.Over, ROUND_PHASE.Freeze)) return;
  const last = st.round;
  st.round++;
  const fresh = spec.between?.(ctx, st, last) ?? false;
  beginRound(ctx, st, spec, fresh);
}

/** One tick of the machine (in the mode's `tick`, once the world has moved). */
export function tickRounds<S extends RoundsState>(ctx: SimContext, st: S, spec: RoundSpec<S>): void {
  const now = ctx.state.time;
  if (st.phase === ROUND_PHASE.Freeze) {
    spec.freezing?.(ctx, st);
    if (phaseDue(now, st)) goLive(ctx, st, spec);
  } else if (st.phase === ROUND_PHASE.Live) {
    const call = spec.judge(ctx, st);
    if (call) endRound(ctx, st, spec, call.team, call.reason);
  } else if (st.phase === ROUND_PHASE.Over && phaseDue(now, st)) afterRound(ctx, st, spec);
}

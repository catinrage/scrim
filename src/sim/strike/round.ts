/**
 * Strike's round machine (docs/plan M6.1): the match as it begins, a round's
 * phases on the sim's clock, how a round and the match end.
 *
 *     freeze ──▶ live ──▶ over ──▶ freeze (the next round) … ──▶ end
 *
 * - **freeze**: everyone at its side's spawns, standing by (it may buy);
 *   after `freezeTime` the round goes live.
 * - **live**: the round is played. It ends for the side whose enemies are
 *   all dead ("eliminated": both sides dead at once is the defenders'), or —
 *   the clock out — for the defenders ("time"). **An objective** changes
 *   that only by what it says (sim/strike/objective.ts), never by what it
 *   is: while one is live for a side, the clock no longer ends the round and
 *   that side's own deaths do not lose it — the other side's still win it —,
 *   and an objective may end the round for a side with a reason of its own.
 * - **over**: the winner is in the state and told (`strike` "won"), its
 *   round counted (`teams[i].score`) and everyone paid; play goes on for
 *   `overTime`, and nothing scores. Then the match is over — a team has the
 *   rounds that win it, or every round was played (level: a draw) —, or the
 *   next round begins: after the last of the first half the sides swap
 *   first, and money and the loss ladder start again.
 * - **end**: the match is over (`strike` "match", `mode` "end"): play is
 *   held until whoever hosts it starts another.
 *
 * Everything is the state's (`StrikeState`) and sim time: a match replays
 * exactly, and a snapshot taken at any tick plays on to the same end.
 */
import { STRIKE_ECONOMY, STRIKE_OPTIONS, STRIKE_TEAMS } from "../content/strike";
import type { SimContext } from "../context";
import { removeRacks } from "../drops";
import type { Soldier } from "../state";
import type { ModeOptions } from "../teams/modes";
import { score } from "../teams/teams";
import { clearBombs, issueBomb } from "./bomb-issue";
import { botsBuy } from "./bots";
import { countFunds, halfMoney, payRound, startMoney } from "./economy";
import { otherSide, STRIKE_SIDE } from "./map";
import { resetRound, standBy, standUp } from "./reset";
import { firstSides, swapSides } from "./sides";
import { announce, headcount, lastOfHalf, noObjective, sideOf, teamOn } from "./state";
import { STRIKE_END, STRIKE_PHASE, STRIKE_REASON, type StrikeState } from "./types";
import { askMatchEnd, askRound } from "../hooks/match";

/** A clock's end is met a hair early: the sim's time is a count of ticks, a knob any number. */
const EPSILON = 1e-9;

/** Has the phase's clock run out (false for a phase no clock ends)? */
const due = (now: number, st: Readonly<StrikeState>): boolean => st.phaseEnds >= 0 && now >= st.phaseEnds - EPSILON;

/** The knobs of Strike's state, as the mode's options `o` make them (content/strike.ts STRIKE_OPTIONS under them). */
type StrikeKnobs = Pick<StrikeState, "scoreLimit" | "rounds" | "freezeTime" | "roundTime" | "overTime" | "buyTime" | "startMoney" | "maxMoney" | "freeMoney" | "buyAnywhere">;

function strikeKnobs(o: ModeOptions): StrikeKnobs {
  const knob = (k: keyof typeof STRIKE_OPTIONS): number => Math.max(0, o[k] ?? STRIKE_OPTIONS[k]);
  const scoreLimit = Math.max(1, Math.floor(knob("scoreLimit")));
  return {
    scoreLimit,
    rounds: knob("rounds") >= 1 ? Math.floor(knob("rounds")) : Math.max(1, 2 * (scoreLimit - 1)),
    freezeTime: knob("freezeTime"),
    roundTime: knob("roundTime"),
    overTime: knob("overTime"),
    buyTime: knob("buyTime"),
    startMoney: Math.min(knob("startMoney"), knob("maxMoney")),
    maxMoney: knob("maxMoney"),
    freeMoney: knob("freeMoney") > 0 ? 1 : 0,
    buyAnywhere: knob("buyAnywhere") > 0 ? 1 : 0,
  };
}

/** A match as it begins (the mode's `setup`): the first round's freeze, the sides as the mode names them, nothing handed out for free. */
export function startStrike(ctx: SimContext, o: ModeOptions): StrikeState {
  const knobs = strikeKnobs(o);
  const now = ctx.state.time;
  const { freezeTime, buyTime } = knobs;
  // A restart in the second half kept the teams as they stood: the Raiders attack first again.
  firstSides(ctx.state, STRIKE_TEAMS);
  // What is carried is bought: the map's racks and item spawns hand out nothing.
  removeRacks(ctx);
  const teams = ctx.state.teams;
  return {
    phase: STRIKE_PHASE.Freeze,
    round: 1,
    phaseAt: now,
    phaseEnds: now + freezeTime,
    buyUntil: buyTime > 0 ? now + freezeTime + buyTime : -1,
    half: 1,
    ...knobs,
    losses: teams.map(() => STRIKE_ECONOMY.lossStart),
    funds: teams.map(() => 0),
    history: [],
    winner: -1,
    reason: "",
    objective: noObjective(),
    champion: -1,
    endedBy: "",
    botsBought: 0,
  };
}

/** A soldier joined the match (the mode's `onJoin`): its first money, nothing bought — and, in a freeze, it stands by with the rest. */
export function joinStrike(ctx: SimContext, s: Soldier, st: Readonly<StrikeState>): void {
  s.bought = [];
  s.money = 0;
  startMoney(ctx, st, s);
  standBy(ctx, st, s);
}

/** The round's freeze begins: its clocks, a clean slate for the objective, and everyone back at its spawns (`fresh`: with nothing kept). */
function beginRound(ctx: SimContext, st: StrikeState, fresh: boolean): void {
  const now = ctx.state.time;
  st.phase = STRIKE_PHASE.Freeze;
  st.phaseAt = now;
  st.phaseEnds = now + st.freezeTime;
  st.buyUntil = st.buyTime > 0 ? st.phaseEnds + st.buyTime : -1;
  st.winner = -1;
  st.reason = "";
  st.objective = noObjective();
  st.botsBought = 0;
  resetRound(ctx, st, fresh);
  // The bomb a survivor carries through the round is his still (nobody keeps anything when the sides swap); else it is handed out.
  issueBomb(ctx, true);
  announce(ctx, st, "freeze", { value: st.freezeTime });
}

/** The freeze is over: the round is on, its clock running (none where the round has no time). */
export function goLive(ctx: SimContext, st: StrikeState): void {
  // Its hooks may hold the freeze (sim/hooks/match.ts).
  if (!askRound(ctx, ctx.hooks.roundPhase, st.round, STRIKE_PHASE.Freeze, STRIKE_PHASE.Live)) return;
  const now = ctx.state.time;
  st.phase = STRIKE_PHASE.Live;
  st.phaseAt = now;
  st.phaseEnds = st.roundTime > 0 ? now + st.roundTime : -1;
  standUp(ctx);
  announce(ctx, st, "live", { value: st.roundTime });
}

/**
 * The round is over: team `team` won it, for `reason` (`by`: whoever an objective names). Its round is counted,
 * everyone is paid, and play goes on for the round's end. Nothing unless a round is live.
 */
export function endRound(ctx: SimContext, st: StrikeState, winner: number, why: string, by = -1): void {
  if (st.phase !== STRIKE_PHASE.Live || !ctx.state.teams[winner]) return;
  // Its hooks may give it to the other side, or play it on (sim/hooks/match.ts).
  const asked = askRound(ctx, ctx.hooks.roundPhase, st.round, STRIKE_PHASE.Live, STRIKE_PHASE.Over, winner, why);
  if (!asked) return;
  const { winner: team, reason } = asked;
  const now = ctx.state.time;
  const side = sideOf(ctx.state, team);
  st.phase = STRIKE_PHASE.Over;
  st.phaseAt = now;
  st.phaseEnds = now + st.overTime;
  st.winner = team;
  st.reason = reason;
  score(ctx.state, team, 1, ctx);
  st.history.push({ team, side, reason });
  payRound(ctx, st, team, reason);
  announce(ctx, st, "won", { team, side, by, value: ctx.state.teams[team]!.score, note: reason });
}

/** A live round as the tick left it: who is dead, what the clock says (see the header). */
function judge(ctx: SimContext, st: StrikeState): void {
  const state = ctx.state;
  const attackers = teamOn(state, STRIKE_SIDE.Attackers);
  const defenders = teamOn(state, STRIKE_SIDE.Defenders);
  if (attackers < 0 || defenders < 0) return;
  // A side is dead when it has players and none of them lives (a side nobody plays is never beaten that way).
  const dead = (team: number): boolean => {
    const n = headcount(state.soldiers, team);
    return n.all > 0 && n.alive === 0;
  };
  const live = st.objective.side;
  if (live >= 0) {
    // An objective is live for a side: only the other side's death ends the round here; the rest is the objective's to say.
    const other = teamOn(state, otherSide(live));
    if (other >= 0 && dead(other)) endRound(ctx, st, teamOn(state, live), STRIKE_REASON.Eliminated);
    return;
  }
  if (dead(attackers)) endRound(ctx, st, defenders, STRIKE_REASON.Eliminated);
  else if (dead(defenders)) endRound(ctx, st, attackers, STRIKE_REASON.Eliminated);
  else if (due(state.time, st)) endRound(ctx, st, defenders, STRIKE_REASON.Time);
}

/** The match is over: team `team` won it (-1: a draw), for `why`. Play is held from now. (Its hooks may say otherwise: false.) */
export function endMatch(ctx: SimContext, st: StrikeState, leader: number, why: string): boolean {
  // Its hooks may name another winner, or play on: the next round (sim/hooks/match.ts).
  const team = askMatchEnd(ctx, ctx.hooks.matchEnd, leader, why);
  if (team === null) return false;
  st.phase = STRIKE_PHASE.End;
  st.phaseAt = ctx.state.time;
  st.phaseEnds = -1;
  st.champion = team;
  st.endedBy = why;
  // The bomb goes with its last round, and so does what it said: nothing is live in a match that is over.
  st.objective = noObjective();
  clearBombs(ctx);
  announce(ctx, st, "match", { team, side: team >= 0 ? sideOf(ctx.state, team) : -1, value: team >= 0 ? ctx.state.teams[team]!.score : 0, note: why });
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "end", winner: team, match: 1 });
  return true;
}

/** The round's end has run: the match is over, or the next round begins (the sides swapped first, after the half's last). */
export function afterRound(ctx: SimContext, st: StrikeState): void {
  // The knobs as the match has them now: what was changed in play is taken here, as the next round comes (STRIKE_RETUNES).
  if (ctx.modeOptions) Object.assign(st, strikeKnobs(ctx.modeOptions));
  const teams = ctx.state.teams;
  let leader = -1;
  let tied = false;
  teams.forEach((t, i) => {
    if (leader < 0 || t.score > teams[leader]!.score) {
      leader = i;
      tied = false;
    } else if (t.score === teams[leader]!.score) tied = true;
  });
  if (leader >= 0 && teams[leader]!.score >= st.scoreLimit && endMatch(ctx, st, leader, STRIKE_END.Score)) return;
  if (st.round >= st.rounds && endMatch(ctx, st, tied ? -1 : leader, STRIKE_END.Rounds)) return;
  // Its hooks may let the round's end last (sim/hooks/match.ts).
  if (!askRound(ctx, ctx.hooks.roundPhase, st.round, STRIKE_PHASE.Over, STRIKE_PHASE.Freeze)) return;
  const swap = lastOfHalf(st, st.round);
  st.round++;
  if (swap) {
    swapSides(ctx.state);
    st.half++;
    halfMoney(ctx, st);
    announce(ctx, st, "swap", { value: st.half });
  }
  beginRound(ctx, st, swap);
}

/** One tick of the match (the mode's `tick`, once the world has moved). */
export function tickStrike(ctx: SimContext, st: StrikeState): void {
  const now = ctx.state.time;
  if (st.phase === STRIKE_PHASE.Freeze) {
    // The match's first round, or one whose attackers were not there yet: the bomb is handed out as soon as one is.
    issueBomb(ctx);
    if (due(now, st)) goLive(ctx, st);
  } else if (st.phase === STRIKE_PHASE.Live) judge(ctx, st);
  else if (st.phase === STRIKE_PHASE.Over && due(now, st)) afterRound(ctx, st);
  if (st.phase !== STRIKE_PHASE.End) botsBuy(ctx, st);
  countFunds(ctx, st);
}

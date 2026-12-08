/**
 * Strike's rounds (docs/plan M6.1): Strike is a game of rounds, a child of
 * the base game (sim/rounds/: the round machine, its phases on the sim's
 * clock, how a round and the match end). What it adds is its spec here
 * (`STRIKE_ROUNDS`): its sides, its economy, its bomb.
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
import { afterRound as turnRound, endRound as finishRound, endRounds, firstRound, goLive as startLive, phaseDue, tickRounds } from "../rounds/machine";
import type { RoundCall, RoundSpec } from "../rounds/types";
import type { Soldier } from "../state";
import type { ModeOptions } from "../teams/mode-registry";
import { clearBombs, issueBomb } from "./bomb-issue";
import { botsBuy } from "./bots";
import { countFunds, halfMoney, payRound, startMoney } from "./economy";
import { otherSide, STRIKE_SIDE } from "./map";
import { resetRound, standBy } from "./reset";
import { firstSides, swapSides } from "./sides";
import { announce, headcount, lastOfHalf, noObjective, sideOf, teamOn } from "./state";
import { STRIKE_PHASE, STRIKE_REASON, type StrikeState } from "./types";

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
  const { phase, round, phaseAt, phaseEnds } = firstRound(now, freezeTime);
  return {
    phase,
    round,
    phaseAt,
    phaseEnds,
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
  // If a mid-match freeze-time join/team-switch replaced the bot carrying the bomb, re-issue immediately so the 1-bomb invariant holds.
  if (ctx.state.tick > 0 && st.phase === STRIKE_PHASE.Freeze) issueBomb(ctx);
}

/** A live round as the tick left it: who is dead, what the clock says (see the header). */
function judge(ctx: SimContext, st: StrikeState): RoundCall | null {
  const state = ctx.state;
  const attackers = teamOn(state, STRIKE_SIDE.Attackers);
  const defenders = teamOn(state, STRIKE_SIDE.Defenders);
  if (attackers < 0 || defenders < 0) return null;
  // A side is dead when it has players and none of them lives (a side nobody plays is never beaten that way).
  const dead = (team: number): boolean => {
    const n = headcount(state.soldiers, team);
    return n.all > 0 && n.alive === 0;
  };
  const live = st.objective.side;
  if (live >= 0) {
    // An objective is live for a side: only the other side's death ends the round here; the rest is the objective's to say.
    const other = teamOn(state, otherSide(live));
    return other >= 0 && dead(other) ? { team: teamOn(state, live), reason: STRIKE_REASON.Eliminated } : null;
  }
  if (dead(attackers)) return { team: defenders, reason: STRIKE_REASON.Eliminated };
  if (dead(defenders)) return { team: attackers, reason: STRIKE_REASON.Eliminated };
  if (phaseDue(state.time, st)) return { team: defenders, reason: STRIKE_REASON.Time };
  return null;
}

/** What Strike adds to the round machine (sim/rounds/types.ts `RoundSpec`): its sides, its money, its bomb. */
export const STRIKE_ROUNDS: RoundSpec<StrikeState> = {
  knobs: strikeKnobs,
  // (Its events are its own, `strike`: the side a team plays is said with it.)
  announce: (ctx, st, what, n = {}) => {
    const team = n.team ?? -1;
    const sided = what === "won" || what === "match";
    announce(ctx, st, what, { ...n, ...(sided ? { side: team >= 0 ? sideOf(ctx.state, team) : -1 } : {}) });
  },
  // A round is always somebody's: both sides dead at once is the defenders'.
  draws: false,
  // The round's freeze begins: buying, a clean slate for the objective, everyone back at its spawns, the bomb handed out.
  begin: (ctx, st, fresh) => {
    st.buyUntil = st.buyTime > 0 ? st.phaseEnds + st.buyTime : -1;
    st.objective = noObjective();
    st.botsBought = 0;
    resetRound(ctx, st, fresh);
    // The bomb a survivor carries through the round is his still (nobody keeps anything when the sides swap); else it is handed out.
    issueBomb(ctx, true);
  },
  // The match's first round, or one whose attackers were not there yet: the bomb is handed out as soon as one is.
  freezing: (ctx) => issueBomb(ctx),
  judge,
  result: (ctx, _st, team, reason) => ({ team, side: sideOf(ctx.state, team), reason }),
  won: (ctx, st, team, reason) => payRound(ctx, st, team, reason),
  // After the last round of the first half the sides swap, and money and the loss ladder start again.
  between: (ctx, st, last) => {
    if (!lastOfHalf(st, last)) return false;
    swapSides(ctx.state);
    st.half++;
    halfMoney(ctx, st);
    announce(ctx, st, "swap", { value: st.half });
    return true;
  },
  // The bomb goes with its last round, and so does what it said: nothing is live in a match that is over.
  ended: (ctx, st) => {
    st.objective = noObjective();
    clearBombs(ctx);
  },
};

/** The freeze is over: the round is on. */
export const goLive = (ctx: SimContext, st: StrikeState): void => startLive(ctx, st, STRIKE_ROUNDS);

/** The round is over: team `team` won it, for `reason` (`by`: whoever an objective names). Nothing unless a round is live. */
export const endRound = (ctx: SimContext, st: StrikeState, winner: number, why: string, by = -1): void => finishRound(ctx, st, STRIKE_ROUNDS, winner, why, by);

/** The match is over: team `team` won it (-1: a draw), for `why`. Play is held from now. (Its hooks may say otherwise: false.) */
export const endMatch = (ctx: SimContext, st: StrikeState, leader: number, why: string): boolean => endRounds(ctx, st, STRIKE_ROUNDS, leader, why);

/** The round's end has run: the match is over, or the next round begins (the sides swapped first, after the half's last). */
export const afterRound = (ctx: SimContext, st: StrikeState): void => turnRound(ctx, st, STRIKE_ROUNDS);

/** One tick of the match (the mode's `tick`, once the world has moved). */
export function tickStrike(ctx: SimContext, st: StrikeState): void {
  tickRounds(ctx, st, STRIKE_ROUNDS);
  if (st.phase !== STRIKE_PHASE.End) botsBuy(ctx, st);
  countFunds(ctx, st);
}

/**
 * Strike's test ground (not a test file itself): a small yard that marks out what a round needs — five spawns a
 * side, each side's buy zone round them, a site — and helpers to make a match on it, run it through its phases and
 * kill by hand.
 */
import { applyDamage } from "../src/sim/damage/damage";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE, STRIKE_PHASE, type StrikeState } from "../src/sim/strike/types";
import type { ModeOptions } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, runTicks, type Logged } from "./sim-fixtures";

/**
 * 34 × 11, walls all round, a block in the middle (x 14–19, y 4–7). The attackers' five spawns down x 2 (y 2–6), the
 * defenders' down x 31; waypoints in the corners; a rack by the attackers (a Longshot: Strike takes it away). Each
 * side's buy zone is the five metres round its spawns; site A lies east of the block.
 */
export const STRIKE_YARD_DEF: MapDef = {
  id: "test-strike-yard",
  name: "Strike yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H................................H",
    "H.A..w......................w..B.H",
    "H.A............................B.H",
    "H.A...........######...........B.H",
    "H.A...........######...........B.H",
    "H.A...........######...........B.H",
    "H.............######.............H",
    "H.r..w......................w....H",
    "H................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: { r: { marker: { kind: "prop", prop: "rack", weapon: "longshot" } } },
  entities: [
    { kind: "buy-zone", x: 3, y: 5.5, angle: 0, params: { team: 0, w: 5, h: 9 } },
    { kind: "buy-zone", x: 31, y: 5.5, angle: 0, params: { team: 1, w: 5, h: 9 } },
    { kind: "site", x: 24.5, y: 5.5, angle: 0, params: { name: "A", w: 5, h: 5 } },
    { kind: "callout", x: 17, y: 2, angle: 0, params: { name: "North", w: 8, h: 3 } },
  ],
};
export const STRIKE_YARD = parseMap(STRIKE_YARD_DEF);

/** Spots of the yard: in each side's buy zone, and out in the open (in neither). */
export const SPOT = { west: { x: 3.5, y: 8.5 }, east: { x: 30.5, y: 8.5 }, mid: { x: 10.5, y: 2.5 }, site: { x: 24.5, y: 5.5 } } as const;

/** Short clocks for a test: a second of freeze, ten of round, one of its end; buying for two seconds of the round. */
export const QUICK: ModeOptions = { freezeTime: 1, roundTime: 10, overTime: 1, buyTime: 2 };

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A match of Strike on the yard (`mode`: practice's id for that), its bots' AI off unless asked: soldiers are placed by hand. */
export function strikeSim(modeOptions: ModeOptions = QUICK, opts: SimOptions = {}): Sim {
  return new Sim(STRIKE_YARD, { seed: 5, mode: STRIKE_MODE, ...opts, modeOptions, rules: { botsAi: false, ...opts.rules } });
}

/** The match's state. */
export const strike = (sim: Sim): StrikeState => strikeOf(sim.state)!;

/** `n` soldiers a side, in their buy zones (team 0 west, team 1 east), in roster order: [team 0's …], [team 1's …]. */
export function sides(sim: Sim, n = 1, isBot = false): [Soldier[], Soldier[]] {
  const a: Soldier[] = [];
  const b: Soldier[] = [];
  for (let i = 0; i < n; i++) {
    a.push(addAt(sim, 3.5, 2.5 + i, { team: 0, name: `a${i}`, isBot }));
    b.push(addAt(sim, 30.5, 2.5 + i, { team: 1, name: `b${i}`, isBot, aim: Math.PI }));
  }
  return [a, b];
}

/** Step until the match is in `phase` (at most `most` seconds): the events on the way. Throws if it never gets there. */
export function until(sim: Sim, phase: string, most = 60): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < ticks(most); i++) {
    if (strike(sim).phase === phase) return log;
    log.push(...runTicks(sim, 1));
  }
  if (strike(sim).phase === phase) return log;
  throw new Error(`the match never reached "${phase}" (it is in "${strike(sim).phase}", round ${strike(sim).round})`);
}

/** Through the freeze: the round is live. */
export const goLive = (sim: Sim): Logged[] => until(sim, STRIKE_PHASE.Live);

/** `by` kills `victim` with `source` (a blow no armour stops). */
export function kill(sim: Sim, victim: Soldier, by: Soldier | null = null, source = "ak47"): void {
  applyDamage(sim, victim.id, blow({ damage: 500, attackerId: by?.id ?? -1, source }));
}

/** Team `winner` wins the live round by killing everyone of the other team (the first of the winners credited); then one tick, for the round to be judged. */
export function winRound(sim: Sim, winner: number): Logged[] {
  const by = sim.state.soldiers.find((s) => s.team === winner && s.alive) ?? null;
  for (const s of sim.state.soldiers) if (s.team !== winner && s.alive) kill(sim, s, by);
  return runTicks(sim, 1);
}

/** Play rounds until `rounds` are done, team `winner(round)` taking each by kills; the match is left in the next freeze (or at its end). */
export function playRounds(sim: Sim, rounds: number, winner: (round: number) => number): void {
  for (let i = 0; i < rounds; i++) {
    if (strike(sim).phase === STRIKE_PHASE.End) return;
    goLive(sim);
    const round = strike(sim).round;
    winRound(sim, winner(round));
    for (let t = 0; t < ticks(60) && strike(sim).phase === STRIKE_PHASE.Over; t++) runTicks(sim, 1);
  }
}

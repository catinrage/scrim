/**
 * Elimination, the base game of rounds (sim/teams/mode-elimination.ts, sim/rounds/): a round's freeze, every way it
 * ends — a team down, both down at once, the clock —, nobody back inside one, everyone back with a fresh kit for the
 * next, the match's end; and a script's round controls on it (sim/rounds/control.ts).
 */
import { describe, expect, test } from "bun:test";
import { statusAmount } from "../src/sim/damage/status";
import { ELIMINATION_OPTIONS } from "../src/sim/content/elimination";
import { finishMatch, finishRound, nextRound, startRound } from "../src/sim/rounds/control";
import { STANDBY } from "../src/sim/rounds/standby";
import { roundsOf } from "../src/sim/rounds/state";
import { ROUND_PHASE, ROUND_REASON, ROUNDS_END, type RoundsState } from "../src/sim/rounds/types";
import { Sim } from "../src/sim/sim";
import { strikeOf } from "../src/sim/strike/state";
import { matchOf } from "../src/sim/teams/match";
import { isFrozen, modeById, modeLinks, respawnDelayOf } from "../src/sim/teams/modes";
import type { ModeOptions } from "../src/sim/teams/modes";
import { of, runTicks, type Logged } from "./sim-fixtures";
import { kill, sides, STRIKE_YARD, ticks } from "./strike-fixtures";

/** Short clocks for a test: a second of freeze, ten of round, one of its end; first to 2 of 3. */
const QUICK: ModeOptions = { scoreLimit: 2, rounds: 3, freezeTime: 1, roundTime: 10, overTime: 1 };

const elim = (modeOptions: ModeOptions = QUICK): Sim => new Sim(STRIKE_YARD, { seed: 5, mode: "elimination", modeOptions, rules: { botsAi: false } });
const rounds = (sim: Sim): RoundsState => roundsOf(sim.state)!;
const scores = (sim: Sim): number[] => sim.state.teams.map((t) => t.score);

function until(sim: Sim, phase: string, most = 60): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < ticks(most) && rounds(sim).phase !== phase; i++) log.push(...runTicks(sim, 1));
  expect(rounds(sim).phase).toBe(phase);
  return log;
}

describe("Elimination", () => {
  test("the mode: two teams in rounds, its knobs over the options, no respawn, the dead watch their team; no deathmatch's match, no Strike", () => {
    const m = modeById("elimination");
    expect([m.name, m.teams, m.rules?.spectate, m.late, modeLinks("elimination"), m.rounds !== undefined]).toEqual(["Elimination", ["raiders", "taskforce"], 1, "watches", true, true]);
    const st = rounds(new Sim(STRIKE_YARD, { mode: "elimination" }));
    expect(st).toMatchObject({ phase: ROUND_PHASE.Freeze, round: 1, phaseAt: 0, ...ELIMINATION_OPTIONS, phaseEnds: ELIMINATION_OPTIONS.freezeTime, history: [], winner: -1, champion: -1 });
    const sim = elim();
    expect([matchOf(sim.state), strikeOf(sim.state), rounds(sim).scoreLimit, rounds(sim).rounds]).toEqual([null, null, 2, 3]);
  });

  test("the freeze holds everyone; live, the last team standing takes the round and nobody comes back inside it", () => {
    const sim = elim();
    const [a, b] = sides(sim, 2);
    expect(a.every((s) => statusAmount(s, STANDBY) > 0)).toBe(true);
    const live = until(sim, ROUND_PHASE.Live);
    expect(of(live, "round").map((e) => e.what)).toEqual(["live"]);
    kill(sim, b[0]!, a[0]!);
    expect(respawnDelayOf(sim, b[0]!)).toBeNull();
    runTicks(sim, ticks(3));
    expect([b[0]!.alive, rounds(sim).phase, a[0]!.kills, scores(sim)]).toEqual([false, ROUND_PHASE.Live, 1, [0, 0]]);
    kill(sim, b[1]!, a[1]!);
    const won = runTicks(sim, 1);
    expect(of(won, "round").map((e) => [e.what, e.team, e.value, e.note])).toEqual([["won", 0, 1, ROUND_REASON.Eliminated]]);
    expect([rounds(sim).phase, rounds(sim).winner, scores(sim), rounds(sim).history]).toEqual([ROUND_PHASE.Over, 0, [1, 0], [{ team: 0, reason: "eliminated" }]]);
  });

  test("the next round brings everyone back, whole and with a fresh kit, at its team's spawns, standing by", () => {
    const sim = elim();
    const [a, b] = sides(sim, 1);
    until(sim, ROUND_PHASE.Live);
    a[0]!.items = a[0]!.items.slice(0, 1);
    a[0]!.hp = 20;
    kill(sim, b[0]!, a[0]!);
    const next = until(sim, ROUND_PHASE.Freeze);
    expect(of(next, "round").map((e) => [e.what, e.round])).toEqual([["won", 1], ["freeze", 2]]);
    expect(of(next, "roundReset")).toHaveLength(1);
    for (const s of [a[0]!, b[0]!]) {
      expect([s.alive, s.hp, s.items.length > 1, statusAmount(s, STANDBY) > 0]).toEqual([true, 100, true, true]);
    }
    expect(a[0]!.x).toBeLessThan(5);
    expect(b[0]!.x).toBeGreaterThan(29);
  });

  test("both teams down on one tick draw the round; the clock out, the team with more alive takes it (level: a draw)", () => {
    const sim = elim();
    const [a, b] = sides(sim, 2);
    until(sim, ROUND_PHASE.Live);
    kill(sim, a[0]!);
    kill(sim, a[1]!);
    kill(sim, b[0]!);
    kill(sim, b[1]!);
    runTicks(sim, 1);
    expect([rounds(sim).phase, rounds(sim).winner, scores(sim)]).toEqual([ROUND_PHASE.Over, -1, [0, 0]]);
    until(sim, ROUND_PHASE.Live);
    kill(sim, a[0]!);
    until(sim, ROUND_PHASE.Over, 12);
    expect([rounds(sim).winner, rounds(sim).reason, scores(sim)]).toEqual([1, ROUND_REASON.Time, [0, 1]]);
    expect(rounds(sim).history.map((r) => r.team)).toEqual([-1, 1]);
  });

  test("first to the rounds that win takes the match; play is held at its end", () => {
    const sim = elim();
    const [a, b] = sides(sim, 1);
    const log: Logged[] = [];
    for (let round = 0; round < 2; round++) {
      until(sim, ROUND_PHASE.Live);
      kill(sim, b[0]!, a[0]!);
      log.push(...runTicks(sim, ticks(1.5)));
    }
    expect([rounds(sim).phase, rounds(sim).champion, rounds(sim).endedBy, isFrozen(sim)]).toEqual([ROUND_PHASE.End, 0, ROUNDS_END.Score, true]);
    expect(of(log, "mode").map((e) => [e.what, e.winner])).toEqual([["end", 0]]);
    expect(of(log, "round").at(-1)).toMatchObject({ what: "match", team: 0, value: 2, note: "score" });
  });

  test("a script's round controls move the machine on, and may draw a round", () => {
    const sim = elim({ ...QUICK, freezeTime: 30, roundTime: 0, overTime: 30 });
    sides(sim, 1);
    expect([finishRound(sim, 0), nextRound(sim)]).toEqual([false, false]);
    expect(startRound(sim)).toBe(true);
    expect(finishRound(sim, -1, "skipped")).toBe(true);
    expect([rounds(sim).winner, rounds(sim).reason, scores(sim)]).toEqual([-1, "skipped", [0, 0]]);
    expect(nextRound(sim)).toBe(true);
    expect([rounds(sim).phase, rounds(sim).round]).toEqual([ROUND_PHASE.Freeze, 2]);
    expect(finishMatch(sim, 1)).toBe(true);
    expect([rounds(sim).phase, rounds(sim).champion]).toEqual([ROUND_PHASE.End, 1]);
  });
});

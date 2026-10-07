/**
 * A mode's knobs changed in play (sim/actions.ts `setModeOptions`; sim/teams/modes.ts `retunes`): the action a
 * server's `mp.*` sends for a score limit, a time limit, a round's clock. A match's clock takes its limits at once,
 * Strike its round's knobs as the next round comes, and the knobs are the match's from then on — a restart starts from
 * them, a replay of the action log plays them again.
 */
import { describe, expect, test } from "bun:test";
import { ActionPlayback } from "../src/sim/actions";
import { Sim } from "../src/sim/sim";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { matchOf } from "../src/sim/teams/match";
import { knobTakes, modeById } from "../src/sim/teams/modes";
import { RANGE, runTicks } from "./sim-fixtures";
import { goLive, sides, strike, strikeSim, ticks, until, winRound } from "./strike-fixtures";

describe("setModeOptions", () => {
  test("is checked: knob names of their shape and finite numbers; a mode without any of them answers false", () => {
    const sim = new Sim(RANGE, { mode: "tdm" });
    expect(sim.dispatch({ type: "setModeOptions", options: { scoreLimit: Number.NaN } })).toBe(false);
    expect(sim.dispatch({ type: "setModeOptions", options: { __proto__: 3 } as unknown as Record<string, number> })).toBe(false);
    expect(sim.dispatch({ type: "setModeOptions", options: {} })).toBe(false);
    expect(sim.dispatch({ type: "setModeOptions", options: { freezeTime: 3 } })).toBe(false);
    expect(sim.actionLog.length).toBe(1);
    expect(sim.modeOptions.scoreLimit).toBe(25);
  });

  test("a match's limits are taken at once (the clock re-reads them), kept by the next match and a restart", () => {
    const sim = new Sim(RANGE, { mode: "tdm" });
    expect([knobTakes(modeById("tdm"), "scoreLimit"), knobTakes(modeById("tdm"), "timeLimit"), knobTakes(modeById("tdm"), "intermission")]).toEqual(["now", "now", "match"]);
    expect(sim.dispatch({ type: "setModeOptions", options: { timeLimit: 2, scoreLimit: 7 } })).toBe(true);
    expect([matchOf(sim.state)!.timeLimit, matchOf(sim.state)!.scoreLimit, sim.modeOptions.timeLimit]).toEqual([2, 7, 2]);
    runTicks(sim, ticks(2.1));
    expect([matchOf(sim.state)!.phase, matchOf(sim.state)!.endedBy]).toEqual(["over", "time"]);
    sim.dispatch({ type: "reset" });
    expect([matchOf(sim.state)!.timeLimit, matchOf(sim.state)!.scoreLimit]).toEqual([2, 7]);
  });

  test("Strike's round knobs wait for the next round: the round under way keeps its clock", () => {
    const sim = strikeSim({ freezeTime: 1, roundTime: 10, overTime: 1, buyTime: 2 });
    sides(sim, 1);
    expect(knobTakes(modeById("strike"), "roundTime")).toBe("round");
    expect(sim.dispatch({ type: "setModeOptions", options: { freezeTime: 3, roundTime: 40, scoreLimit: 2 } })).toBe(true);
    // (Round 1's freeze and clock are as they were.)
    expect([strike(sim).freezeTime, strike(sim).roundTime, strike(sim).phaseEnds]).toEqual([1, 10, 1]);
    goLive(sim);
    expect(strike(sim).phaseEnds - strike(sim).phaseAt).toBe(10);
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.Freeze);
    expect([strike(sim).round, strike(sim).freezeTime, strike(sim).roundTime, strike(sim).scoreLimit, strike(sim).rounds]).toEqual([2, 3, 40, 2, 2]);
    expect(strike(sim).phaseEnds - strike(sim).phaseAt).toBe(3);
    goLive(sim);
    expect(strike(sim).phaseEnds - strike(sim).phaseAt).toBe(40);
    // Two rounds to win, the second won: the match is over.
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.End);
    expect(strike(sim).champion).toBe(0);
  });

  test("the action log plays the change again: a replay of it ends where the match did", () => {
    const sim = strikeSim();
    sides(sim, 1);
    const start = sim.snapshot();
    // (What was logged before the snapshot is in it.)
    const before = sim.actionLog.length;
    const idle = new Map(sim.state.soldiers.map((s) => [s.id, {}]));
    const step = (s: Sim, actions = playback(s)): void => s.step(idle as never, actions);
    let playback = (_s: Sim): never[] => [];
    for (let i = 0; i < 5; i++) step(sim);
    sim.dispatch({ type: "setModeOptions", options: { roundTime: 33 } });
    // (Round 1 runs out by its clock: nobody is hurt by hand, so the log is the whole of the input.)
    while (strike(sim).round < 2 || strike(sim).phase !== STRIKE_PHASE.Live) step(sim);
    expect(strike(sim).roundTime).toBe(33);
    const again = strikeSim();
    again.loadState(start);
    const replayed = new ActionPlayback(sim.actionLog.slice(before));
    playback = (s) => replayed.due(s.state.tick + 1) as never[];
    while (again.state.tick < sim.state.tick) step(again);
    expect(strike(again).roundTime).toBe(33);
    expect(again.stateHash()).toBe(sim.stateHash());
  });
});

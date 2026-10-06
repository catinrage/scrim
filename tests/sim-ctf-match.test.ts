/**
 * A match of Capture the Flag (sim/ctf/match.ts, sim/teams/mode-ctf.ts): first to the captures that win, or the most
 * when the clock runs out; level, overtime until the next capture — a draw if none comes —; play held at the end, and
 * after the intermission a fresh match with the flags home and every count at nought. The dead wait the mode's 5 s,
 * whole (Space does not cut it short), and come back at their team's spawns with Team Deathmatch's kit.
 */
import { describe, expect, test } from "bun:test";
import { CTF_OPTIONS } from "../src/sim/content/ctf";
import { SANDBOX_KIT } from "../src/sim/content/kits";
import { ctfProblems } from "../src/sim/ctf/invariants";
import { clockLeft, inOvertime } from "../src/sim/ctf/state";
import { CTF_MODE, FLAG_STATE } from "../src/sim/ctf/types";
import { BUTTON } from "../src/sim/command";
import { kitLoadout } from "../src/sim/items/inventory";
import { MATCH } from "../src/sim/teams/match";
import { isFrozen, modeById, modeHasTools, modeHurries } from "../src/sim/teams/modes";
import { captureWith, ctf, ctfSim, flagOf, kill, pair, SPOT, stand, ticks, touch } from "./ctf-fixtures";
import { cmd, of, runTicks } from "./sim-fixtures";

describe("the mode", () => {
  test("is in the registry as Team Deathmatch's kin: its sides, its knobs, its tools, a wait served whole", () => {
    const m = modeById(CTF_MODE);
    expect([m.name, m.teams, m.options]).toEqual(["Capture the Flag", ["raiders", "taskforce"], CTF_OPTIONS]);
    expect(CTF_OPTIONS).toMatchObject({ scoreLimit: 3, timeLimit: 600, overtime: 180, respawn: 5 });
    // Team Deathmatch has the sandbox's tools (docs/plan D22 takes them from competitive Strike only): so has this.
    expect([modeHasTools(CTF_MODE), modeHasTools("tdm")]).toEqual([true, true]);
    expect([modeHurries(CTF_MODE), modeHurries("tdm")]).toEqual([false, true]);
    expect(m.link).toBe(true);
  });
});

describe("winning", () => {
  test("the captures that win end the match: the winner, play held, the next match after the intermission", () => {
    const sim = ctfSim({ scoreLimit: 2, intermission: 3 });
    const [raider] = pair(sim);
    captureWith(sim, raider, 1);
    expect(ctf(sim).phase).toBe(MATCH.Play);
    // (The match ends on the tick of the capture: the mode's tick comes after the flags'.)
    const log = captureWith(sim, raider, 1);
    expect(ctf(sim)).toMatchObject({ phase: MATCH.Over, winner: 0, endedBy: "score", captures: [2, 0] });
    expect(of(log, "mode").map((e) => [e.what, e.winner])).toEqual([["end", 0]]);
    expect(isFrozen(sim)).toBe(true);
    expect(ctfProblems(sim.state)).toEqual([]);
    const next = runTicks(sim, ticks(3) + 1);
    expect(of(next, "mode").map((e) => e.what)).toEqual(["start"]);
    expect(ctf(sim)).toMatchObject({ phase: MATCH.Play, match: 2, captures: [0, 0], returns: [0, 0], tally: [], overtimeAt: -1 });
    expect(sim.state.teams.map((t) => t.score)).toEqual([0, 0]);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("a new match puts both flags home, whatever they were doing, and nobody wears a burden", () => {
    const sim = ctfSim({ timeLimit: 2, overtime: 0, intermission: 1 });
    const [raider, task] = pair(sim);
    // The task force's flag on the raider's back, the raiders' lying out in the field, as the clock runs out level.
    touch(sim, raider, SPOT.east);
    touch(sim, task, SPOT.west);
    stand(sim, task, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    kill(sim, task);
    runTicks(sim, ticks(2));
    expect(ctf(sim)).toMatchObject({ phase: MATCH.Over, winner: -1 });
    expect([flagOf(sim, 0).state, flagOf(sim, 1).state]).toEqual([FLAG_STATE.Dropped, FLAG_STATE.Carried]);
    runTicks(sim, ticks(1) + 2);
    expect(ctf(sim).phase).toBe(MATCH.Play);
    for (const team of [0, 1]) expect(flagOf(sim, team)).toMatchObject({ state: FLAG_STATE.Home, carrier: -1 });
    expect(sim.state.soldiers.every((s) => s.alive && s.status.length === 0)).toBe(true);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("the clock: the team ahead when it runs out wins", () => {
    const sim = ctfSim({ timeLimit: 2 });
    const [raider] = pair(sim);
    captureWith(sim, raider, 1);
    runTicks(sim, ticks(2));
    expect(ctf(sim)).toMatchObject({ phase: MATCH.Over, winner: 0, endedBy: "time" });
  });

  test("level when it runs out: overtime, and the next capture wins it", () => {
    const sim = ctfSim({ timeLimit: 2, overtime: 30 });
    const [raider] = pair(sim);
    const log = runTicks(sim, ticks(2) + 1);
    expect(of(log, "mode").map((e) => e.what)).toEqual(["overtime"]);
    const st = ctf(sim);
    expect([st.phase, inOvertime(st)]).toEqual([MATCH.Play, true]);
    expect(clockLeft(sim.state.time, st)).toBeGreaterThan(29);
    runTicks(sim, ticks(5));
    expect(ctf(sim).phase).toBe(MATCH.Play);
    captureWith(sim, raider, 1);
    runTicks(sim, 1);
    expect(ctf(sim)).toMatchObject({ phase: MATCH.Over, winner: 0, endedBy: "overtime" });
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("overtime runs out with nobody scoring: a draw — and without overtime, a level clock is a draw at once", () => {
    const sim = ctfSim({ timeLimit: 2, overtime: 3 });
    pair(sim);
    runTicks(sim, ticks(5) + 2);
    expect(ctf(sim)).toMatchObject({ phase: MATCH.Over, winner: -1, endedBy: "time" });
    const flat = ctfSim({ timeLimit: 2, overtime: 0 });
    pair(flat);
    runTicks(flat, ticks(2) + 1);
    expect(ctf(flat)).toMatchObject({ phase: MATCH.Over, winner: -1, endedBy: "time", overtimeAt: -1 });
  });
});

describe("the dead", () => {
  test("wait the mode's 5 s whole — Space does nothing — and come back at their spawns with Team Deathmatch's kit", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    kill(sim, raider);
    runTicks(sim, ticks(4.5), () => new Map([[raider.id, cmd({ buttons: BUTTON.Respawn })]]));
    runTicks(sim, ticks(0.3), (i) => new Map([[raider.id, cmd({ buttons: i % 2 === 0 ? BUTTON.Respawn : 0 })]]));
    expect(raider.alive).toBe(false);
    runTicks(sim, ticks(0.3));
    expect(raider.alive).toBe(true);
    expect(raider.x).toBeCloseTo(2.5, 5);
    expect(raider.items.map((it) => it.def)).toEqual(kitLoadout(SANDBOX_KIT, raider.spawnPrimary).map((e) => e.item));
  });
});

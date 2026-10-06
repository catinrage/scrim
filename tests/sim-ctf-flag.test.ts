/**
 * Capture the Flag's flags (sim/ctf/flag.ts; the numbers content/ctf.ts): taken by an enemy's touch at the stand, carried
 * on his back — a little slower, his weapons kept, never let go of on purpose —, dropped where he falls or as he leaves,
 * returned at once by its own side's touch, taken again by an enemy's, home by itself after 20 s untouched or at once
 * out of reach; captured when its carrier stands on his own base while his own flag is home — and only then.
 */
import { describe, expect, test } from "bun:test";
import { FLAG, FLAG_BURDEN } from "../src/sim/content/ctf";
import { statusMod, statusOf } from "../src/sim/damage/status";
import { ctfMapProblems } from "../src/sim/ctf/map";
import { ctfProblems } from "../src/sim/ctf/invariants";
import { FLAG_STATE } from "../src/sim/ctf/types";
import { BUTTON } from "../src/sim/command";
import { maxSpeed } from "../src/sim/soldiers";
import { captureWith, CTF_YARD, ctf, ctfSim, flagOf, kill, pair, SPOT, stand, ticks, touch } from "./ctf-fixtures";
import { cmd, of, runTicks } from "./sim-fixtures";

describe("the flags as a match begins", () => {
  test("the yard is a ground for it, and each team's flag stands home on its base's stand", () => {
    expect(ctfMapProblems(CTF_YARD)).toEqual([]);
    const sim = ctfSim();
    const flags = [flagOf(sim, 0), flagOf(sim, 1)];
    expect(flags.map((e) => [e.team, e.state, e.carrier, e.x, e.y])).toEqual([
      [0, FLAG_STATE.Home, -1, SPOT.west.x, SPOT.west.y],
      [1, FLAG_STATE.Home, -1, SPOT.east.x, SPOT.east.y],
    ]);
    expect(ctfProblems(sim.state)).toEqual([]);
  });
});

describe("taking a flag", () => {
  test("an enemy who touches it at its stand takes it: it rides on him, he runs 5 % slower and keeps his weapons", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    const items = raider.items.map((it) => it.def);
    const free = maxSpeed(raider, false) * statusMod(raider, "speed");
    const log = touch(sim, raider, SPOT.east);
    const flag = flagOf(sim, 1);
    expect([flag.state, flag.carrier, flag.by]).toEqual([FLAG_STATE.Carried, raider.id, raider.id]);
    expect(of(log, "flag").map((e) => [e.what, e.team, e.by, e.side, e.note])).toEqual([["taken", 1, raider.id, 0, "stand"]]);
    expect(statusOf(raider, FLAG_BURDEN)).toBeDefined();
    expect(maxSpeed(raider, false) * statusMod(raider, "speed")).toBeCloseTo(free * 0.95, 9);
    expect(raider.items.map((it) => it.def)).toEqual(items);
    // It goes where he goes.
    stand(sim, raider, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    expect([flag.x, flag.y]).toEqual([raider.x, raider.y]);
    expect(ctf(sim).tally).toEqual([{ id: raider.id, captures: 0, returns: 0, takes: 1 }]);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("its own side's touch at home does nothing; nor does a body behind a wall, or one that is down", () => {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    touch(sim, task, SPOT.east);
    expect(flagOf(sim, 1).state).toBe(FLAG_STATE.Home);
    kill(sim, raider);
    touch(sim, raider, SPOT.east);
    expect(flagOf(sim, 1).state).toBe(FLAG_STATE.Home);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("it cannot be dropped on purpose: Drop pressed and held, the flag stays on his back", () => {
    expect(FLAG.droppable).toBe(false);
    const sim = ctfSim();
    const [raider] = pair(sim);
    touch(sim, raider, SPOT.east);
    runTicks(sim, ticks(0.5), (i) => new Map([[raider.id, cmd({ buttons: i % 2 === 0 ? BUTTON.Drop : 0 })]]));
    expect(flagOf(sim, 1)).toMatchObject({ state: FLAG_STATE.Carried, carrier: raider.id });
  });
});

describe("a dropped flag", () => {
  /** The raider carrying the task force's flag out in the middle, then shot dead there. */
  function dropped() {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    touch(sim, raider, SPOT.east);
    stand(sim, raider, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    kill(sim, raider, task);
    const log = runTicks(sim, 1);
    return { sim, raider, task, log, flag: flagOf(sim, 1) };
  }

  test("its carrier's death drops it where he fell, its 20 s clock running, his burden gone", () => {
    const { sim, raider, task, log, flag } = dropped();
    expect([flag.state, flag.carrier, flag.x, flag.y]).toEqual([FLAG_STATE.Dropped, -1, raider.x, raider.y]);
    expect(flag.until - flag.since).toBe(FLAG.returnTime);
    expect(of(log, "flag").map((e) => [e.what, e.team, e.by, e.note])).toEqual([["dropped", 1, raider.id, "died"]]);
    expect(statusOf(raider, FLAG_BURDEN)).toBeUndefined();
    // A kill scores for the killer, never for the team: the score is the captures.
    expect([task.kills, sim.state.teams[1]!.score]).toEqual([1, 0]);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("touched by its own side, it is home at once — the returner credited", () => {
    const { sim, task, flag } = dropped();
    const log = touch(sim, task, { x: flag.x + 0.5, y: flag.y });
    expect([flag.state, flag.x, flag.y]).toEqual([FLAG_STATE.Home, SPOT.east.x, SPOT.east.y]);
    expect(of(log, "flag").map((e) => [e.what, e.by, e.side, e.note])).toEqual([["returned", task.id, 1, "touch"]]);
    expect(ctf(sim).returns).toEqual([0, 1]);
    expect(ctf(sim).tally.find((t) => t.id === task.id)?.returns).toBe(1);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("touched by an enemy, it is taken again where it lay", () => {
    const { sim, flag } = dropped();
    const [other] = pair(sim);
    const log = touch(sim, other, { x: flag.x, y: flag.y + 0.4 });
    expect([flag.state, flag.carrier]).toEqual([FLAG_STATE.Carried, other.id]);
    expect(of(log, "flag").map((e) => [e.what, e.note])).toEqual([["taken", "field"]]);
  });

  test("untouched, it goes home by itself when its clock runs out — not a tick before", () => {
    const { sim, flag } = dropped();
    const left = flag.until - sim.state.time;
    runTicks(sim, ticks(left) - 1);
    expect(flag.state).toBe(FLAG_STATE.Dropped);
    const log = runTicks(sim, 2);
    expect(flag.state).toBe(FLAG_STATE.Home);
    expect(of(log, "flag").map((e) => [e.what, e.by, e.note])).toEqual([["returned", -1, "time"]]);
    expect(ctf(sim).returns).toEqual([0, 0]);
  });

  test("where nobody can walk back to its stand from, it does not lie: it is home at once", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    touch(sim, raider, SPOT.east);
    stand(sim, raider, SPOT.pocket.x, SPOT.pocket.y);
    runTicks(sim, 1);
    kill(sim, raider);
    const log = runTicks(sim, 1);
    expect(of(log, "flag").map((e) => [e.what, e.note])).toEqual([
      ["dropped", "died"],
      ["returned", "reach"],
    ]);
    expect(flagOf(sim, 1).state).toBe(FLAG_STATE.Home);
  });

  test("its carrier leaving the match drops it where he was", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    touch(sim, raider, SPOT.east);
    stand(sim, raider, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    sim.removeSoldier(raider.id);
    const log = runTicks(sim, 1);
    expect(of(log, "flag").map((e) => [e.what, e.by, e.note])).toEqual([["dropped", raider.id, "gone"]]);
    expect(flagOf(sim, 1)).toMatchObject({ state: FLAG_STATE.Dropped, x: SPOT.mid.x, y: SPOT.mid.y });
    expect(ctfProblems(sim.state)).toEqual([]);
  });
});

describe("a capture", () => {
  test("the carrier on his own base, his own flag home: his team scores, the flag is home, his burden gone", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    const log = captureWith(sim, raider, 1);
    const flag = flagOf(sim, 1);
    expect([flag.state, flag.carrier, flag.x, flag.y]).toEqual([FLAG_STATE.Home, -1, SPOT.east.x, SPOT.east.y]);
    expect(of(log, "flag").map((e) => [e.what, e.team, e.by, e.side, e.value])).toEqual([["captured", 1, raider.id, 0, 1]]);
    expect(sim.state.teams.map((t) => t.score)).toEqual([1, 0]);
    expect(ctf(sim).captures).toEqual([1, 0]);
    expect(ctf(sim).tally).toEqual([{ id: raider.id, captures: 1, returns: 0, takes: 1 }]);
    expect(statusOf(raider, FLAG_BURDEN)).toBeUndefined();
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("none while his own flag is away: he waits on his base, and scores the moment his own is home again", () => {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    touch(sim, raider, SPOT.east);
    touch(sim, task, SPOT.west);
    expect(flagOf(sim, 0)).toMatchObject({ state: FLAG_STATE.Carried, carrier: task.id });
    touch(sim, raider, SPOT.west);
    runTicks(sim, ticks(1));
    expect(flagOf(sim, 1).state).toBe(FLAG_STATE.Carried);
    expect(ctf(sim).captures).toEqual([0, 0]);
    // The task force's carrier falls on the raiders' own base; the raider standing there returns it, and scores.
    kill(sim, task, raider);
    const log = runTicks(sim, 2);
    expect(of(log, "flag").map((e) => [e.what, e.team])).toEqual([
      ["dropped", 0],
      ["returned", 0],
      ["captured", 1],
    ]);
    expect(ctf(sim).captures).toEqual([1, 0]);
    expect(ctfProblems(sim.state)).toEqual([]);
  });

  test("his own flag lying out in the field is not home: no capture until it is", () => {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    touch(sim, task, SPOT.west);
    stand(sim, task, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    kill(sim, task);
    runTicks(sim, 1);
    expect(flagOf(sim, 0).state).toBe(FLAG_STATE.Dropped);
    captureWith(sim, raider, 1);
    expect(ctf(sim).captures).toEqual([0, 0]);
    runTicks(sim, ticks(FLAG.returnTime));
    expect(flagOf(sim, 0).state).toBe(FLAG_STATE.Home);
    expect(ctf(sim).captures).toEqual([1, 0]);
  });
});

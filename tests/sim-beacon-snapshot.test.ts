/**
 * A match of Beacon snapshotted mid-move plays on the same (docs/plan M3.6): taken as the next spot is announced, in
 * the gap with no light, and with the ring held and a point half earned, a fresh sim loaded from it steps tick for tick
 * with the sim it was taken from — the same hashes, the same lights, the same scores — bots and all. And the next spot
 * is nowhere in the state before it is announced: nothing a client is sent knows it sooner.
 */
import { describe, expect, test } from "bun:test";
import { BEACON_MODE } from "../src/sim/beacon/types";
import { Sim } from "../src/sim/sim";
import { beacon, BEACON_ARENA, put, sides, ticks, untilLit, litSpot } from "./beacon-fixtures";

/** A bot match on the arena, four a side. */
function botMatch(seed: number): Sim {
  const sim = new Sim(BEACON_ARENA, { seed, mode: BEACON_MODE, modeOptions: { moveEvery: 12, warn: 4, gap: 3 } });
  for (let i = 0; i < 4; i++) {
    sim.addSoldier({ name: `a${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `b${i}`, team: 1, isBot: true });
  }
  return sim;
}

/** Step both `ticks` times, their hashes compared every tick. */
function lockstep(a: Sim, b: Sim, n: number): void {
  for (let i = 0; i < n; i++) {
    a.step(new Map());
    b.step(new Map());
    if (a.stateHash() !== b.stateHash()) throw new Error(`apart at tick ${a.state.tick}`);
  }
}

/** A fresh sim of the same match, loaded from `sim`'s snapshot. */
function copyOf(sim: Sim, seed: number): Sim {
  const fresh = new Sim(BEACON_ARENA, { seed, mode: BEACON_MODE, modeOptions: { moveEvery: 12, warn: 4, gap: 3 } });
  fresh.loadState(sim.snapshot());
  return fresh;
}

describe("a match of Beacon snapshotted mid-move", () => {
  test("as the next spot is announced, in the gap, and lit again: the copy plays on the same, bots and all", () => {
    const sim = botMatch(31);
    // To the warning of the first light's move.
    while (beacon(sim).next < 0 || beacon(sim).spot < 0) sim.step(new Map());
    const warned = copyOf(sim, 31);
    lockstep(sim, warned, ticks(6));
    // In the gap: no light burns.
    expect(beacon(sim).spot).toBe(-1);
    const gap = copyOf(sim, 31);
    lockstep(sim, gap, ticks(20));
    expect(beacon(sim).lights).toBeGreaterThanOrEqual(3);
    expect(beacon(gap)).toEqual(beacon(sim));
    expect(gap.state.teams.map((t) => t.score)).toEqual(sim.state.teams.map((t) => t.score));
  });

  test("a point half earned in the snapshot falls due in the copy as in the original", () => {
    const sim = new Sim(BEACON_ARENA, { seed: 3, mode: BEACON_MODE, rules: { botsAi: false } });
    const [[a]] = sides(sim, 1);
    untilLit(sim);
    put(a!, litSpot(sim).x, litSpot(sim).y);
    for (let i = 0; i < ticks(1.5); i++) sim.step(new Map());
    const copy = new Sim(BEACON_ARENA, { seed: 3, mode: BEACON_MODE, rules: { botsAi: false } });
    copy.loadState(sim.snapshot());
    lockstep(sim, copy, ticks(0.6));
    expect([sim.state.teams[0]!.score, copy.state.teams[0]!.score]).toEqual([2, 2]);
  });

  test("before it is announced, the next spot is nowhere in the state: the dice draw it at the warning", () => {
    const sim = botMatch(5);
    untilLit(sim);
    const st = beacon(sim);
    expect(st.next).toBe(-1);
    // Two copies whose gameplay dice differ from here on announce different spots (on some seed): it was not decided.
    const spots = new Set<number>();
    for (let k = 0; k < 6; k++) {
      const copy = copyOf(sim, 5);
      copy.state.rng = (copy.state.rng + 0x9e3779b9 * (k + 1)) >>> 0;
      while (beacon(copy).next < 0) copy.step(new Map());
      spots.add(beacon(copy).next);
    }
    expect(spots.size).toBeGreaterThan(1);
  });
});

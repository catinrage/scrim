/**
 * A night is the sim's like everything else (docs/plan principles 2 and 3: pure, deterministic, snapshotted, replayed):
 * a snapshot taken in the middle of a night — the Hollow awake, someone waiting to rise — plays on to the same end on
 * another sim; a recorded bot night (the menu's own recipe) replays hash for hash.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { nightfallProblems } from "../src/sim/nightfall/invariants";
import { NIGHTFALL_MODE, NIGHTFALL_RESULT } from "../src/sim/nightfall/types";
import { createMatch } from "../src/sim/recipe";
import { playReplay, replayProblems, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { Sim } from "../src/sim/sim";
import { DEPOT_MAP, night, nightSim, runTo } from "./nightfall-fixtures";

/** Another sim holding the state of `sim` as it is, by way of JSON, as a client or a file would. */
function resumed(sim: Sim): Sim {
  const snap = JSON.parse(JSON.stringify(sim.snapshot())) as ReturnType<Sim["snapshot"]>;
  const other = new Sim(DEPOT_MAP, { mode: NIGHTFALL_MODE });
  other.loadState(snap);
  expect(other.stateHash()).toBe(sim.stateHash());
  return other;
}

describe("a snapshot of a night", () => {
  test("taken mid-night — the Hollow awake, the fallen waiting to rise — plays on, tick for tick, to the same end", () => {
    const sim = nightSim({ seed: 11, ai: true, options: { timeLimit: 150, wakeAfter: 20, intermission: 0 } });
    // Into the night, until someone is down and waits to rise.
    runTo(sim, 25);
    while (!night(sim).waiting.some((w) => w.rise === 1) && sim.state.time < 140) runTo(sim, sim.state.time + 0.25);
    expect(night(sim).waiting.length).toBeGreaterThan(0);
    const other = resumed(sim);
    const none = new Map();
    for (let t = 0; t < 64 * 130 && night(sim).result === NIGHTFALL_RESULT.Playing; t++) {
      sim.step(none);
      other.step(none);
      if (t % 64 === 0) expect(other.stateHash()).toBe(sim.stateHash());
    }
    expect(night(sim).result).not.toBe(NIGHTFALL_RESULT.Playing);
    expect(night(other)).toEqual(night(sim));
    expect(other.stateHash()).toBe(sim.stateHash());
    expect(nightfallProblems(other.state)).toEqual([]);
  });
});

describe("a recorded night", () => {
  test(
    "the menu's night on the Depot — seven survivor bots and the player's place left to a bot — replays hash for hash",
    () => {
      const recipe: ReplayRecipe = { mode: NIGHTFALL_MODE, map: "depot", bots: [8, 0], seed: 31, options: { modeOptions: { timeLimit: 120, intermission: 0 } } };
      const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
      const recorder = new ReplayRecorder(sim, recipe);
      const none = new Map();
      let step = 0;
      while (night(sim).result === NIGHTFALL_RESULT.Playing && step < 64 * 130) {
        step++;
        sim.step(none);
        recorder.record(none);
      }
      expect(night(sim).result).not.toBe(NIGHTFALL_RESULT.Playing);
      expect(night(sim).turns.length).toBeGreaterThan(0);
      const replay = recorder.replay();
      expect(replayProblems(replay)).toEqual([]);
      expect(playReplay(replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: step, final: sim.stateHash() });
    },
    120_000,
  );
});

/**
 * Seeking in scripted replays (sim/replay-seek.ts):
 * - passing `resolve` to `ReplayRun` verifies scripts so `info.problems` stays empty;
 * - seeking backwards/forwards across mid-match script attach and detach restores attached/staged scripts cleanly;
 * - seeking backwards/forwards in hosted custom games (`deadwatch`, `wildcard`, `shardfall`) reproduces straight-run
 *   state hashes to the bit.
 */
import { describe, expect, test } from "bun:test";
import { customGameScripts } from "../src/custom-games/catalog";
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import { createMatch } from "../src/sim/recipe";
import { encodeReplay, parseReplay, replayMatch, ReplayRecorder, type Replay, type ReplayRecipe } from "../src/sim/replay";
import { ReplayRun } from "../src/sim/replay-seek";
import type { ScriptModule, ScriptResolver } from "../src/sim/scripts/host";
import type { CommandSet } from "../src/sim/sim";
import { hostedMatch, NONE } from "./script-host-fixtures";

const SECOND = 64;

/** A deterministic TS test script: bumps a counter on every postStep so attach/detach history changes stateHash. */
function counterScript(id: string, stepDelta: number): ScriptModule {
  return {
    id,
    source: `test-counter:${id}:${stepDelta}`,
    setup(api) {
      api.hook("postStep", () => {
        const n = Number(api.env.get("n") ?? 0);
        api.env.set("n", n + stepDelta);
      });
    },
  };
}

describe("ReplayRun with scripts", () => {
  test("passes resolve to replayProblems and restores scripts across mid-match attach/detach seeks", () => {
    const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 77 };
    const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
    const alpha = counterScript("test-alpha", 1);
    const beta = counterScript("test-beta", 10);
    sim.scripts.attach(alpha);
    const recorder = new ReplayRecorder(sim, recipe);
    const hashes = [sim.stateHash()];
    const step = (n: number): void => {
      for (let i = 0; i < n; i++) {
        sim.step(NONE);
        recorder.record(NONE);
        hashes.push(sim.stateHash());
      }
    };
    step(40);
    const betaHash = sim.scripts.stage(beta);
    sim.dispatch({ type: "script", op: "attach", id: beta.id, hash: betaHash });
    step(40);
    sim.dispatch({ type: "script", op: "detach", id: alpha.id, note: "done" });
    step(40);

    const replay = parseReplay(encodeReplay(recorder.replay()));
    const resolve: ScriptResolver = (ref) => {
      if (ref.id === alpha.id) return counterScript("test-alpha", 1);
      if (ref.id === beta.id) return counterScript("test-beta", 10);
      return null;
    };
    const { sim: play } = replayMatch(replay, mapById, resolve);
    const run = new ReplayRun(replay, play, { every: 32 }, resolve);
    expect(run.info.problems).toEqual([]);

    for (const to of [120, 20, 60, 100, 0, 120, 45, 95, 10]) {
      expect(run.seek(play, to)).toBe(true);
      expect({ to, step: run.info.step, hash: play.stateHash() }).toEqual({ to, step: to, hash: hashes[to]! });
    }
    expect(run.info.differsAt).toBe(-1);
  });

  async function checkHostedSeek(name: string, recipe: ReplayRecipe, steps: number, jumps: readonly number[], onStep?: (sim: import("../src/sim/sim").Sim, step: number) => void): Promise<void> {
    const h = await hostedMatch(recipe, customGameScripts(name));
    let replay: Replay;
    const hashes = [h.sim.stateHash()];
    try {
      const recorder = new ReplayRecorder(h.sim, recipe);
      const empty: CommandSet = new Map();
      for (let s = 1; s <= steps; s++) {
        onStep?.(h.sim, s);
        h.sim.step(empty);
        recorder.record(empty);
        hashes.push(h.sim.stateHash());
      }
      replay = parseReplay(encodeReplay(recorder.replay()));
    } finally {
      h.host.close();
    }
    const resolve = await ScriptHost.resolver(replay.scripts!);
    const { sim } = replayMatch(replay, mapById, resolve);
    const run = new ReplayRun(replay, sim, { every: 64 }, resolve);
    expect(run.info.problems).toEqual([]);
    for (const to of jumps) {
      expect(run.seek(sim, to)).toBe(true);
      expect({ name, to, hash: sim.stateHash() }).toEqual({ name, to, hash: hashes[to]! });
      if (to + 5 <= steps) {
        for (let k = 0; k < 5; k++) run.step(sim);
        expect({ name, after: to + 5, hash: sim.stateHash() }).toEqual({ name, after: to + 5, hash: hashes[to + 5]! });
      }
    }
    expect(run.info.differsAt).toBe(-1);
  }

  test("deadwatch: seeking backwards and forwards reproduces straight-run state", async () => {
    const recipe: ReplayRecipe = { mode: "deadwatch", map: "quarantine", bots: [0, 0], seed: 19, options: { players: [{ name: "Ada", team: 0 }] } };
    await checkHostedSeek("deadwatch", recipe, 12 * SECOND, [10 * SECOND, 3 * SECOND, 8 * SECOND, 1 * SECOND, 12 * SECOND, 4 * SECOND]);
  }, 60_000);

  test("wildcard: seeking backwards and forwards reproduces straight-run state", async () => {
    const recipe: ReplayRecipe = { mode: "wildcard", map: "wildcard", bots: [2, 2], seed: 23 };
    await checkHostedSeek("wildcard", recipe, 12 * SECOND, [10 * SECOND, 3 * SECOND, 8 * SECOND, 1 * SECOND, 12 * SECOND, 4 * SECOND]);
  }, 60_000);

  test("shardfall: seeking backwards and forwards reproduces straight-run state", async () => {
    const recipe: ReplayRecipe = { mode: "shardfall", map: "meridian", bots: [5, 5], seed: 7 };
    const steps = 35 * SECOND;
    await checkHostedSeek(
      "shardfall",
      recipe,
      steps,
      [33 * SECOND, 10 * SECOND + 7, 25 * SECOND + 3, 5 * SECOND, 35 * SECOND, 18 * SECOND + 11],
      (sim, s) => {
        if (s === 32) sim.dispatch({ type: "script", op: "call", id: "shardfall", name: "cmd:sf.go", args: [-1] });
      },
    );
  }, 120_000);
});

/**
 * A program that fails to build, or to draw (defects E1, E2: render/program-builds.ts): it is a state, not a crash. An
 * optional program is given up — its feature is skipped, the others build on; a required one stops the game with an
 * error that names it and the backend; a program with an alternative (its weather-free copy, the full one) is only
 * fatal when both failed. A first draw that raises a GL error (the probe) is a failed build like a failed compile.
 */
import { describe, expect, test } from "bun:test";
import { ContextLostError } from "../src/render/gl-errors";
import { ProgramBuilds, ProgramFailedError, type BuildOptions, type ProgramCompiler } from "../src/render/program-builds";

const BACKEND = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)";

/** A fake driver: every program completes at once; the named ones fail to compile, to draw, or lose the context. */
function fakeDriver(fails: { compile?: string[]; draw?: string[]; lost?: string[] } = {}) {
  const log: string[] = [];
  const compiler: ProgramCompiler<string> = {
    start: (spec) => (log.push(`start ${spec.label}`), spec.label),
    isComplete: () => true,
    finalize: (p) => {
      if (fails.lost?.includes(p)) throw new ContextLostError();
      if (fails.compile?.includes(p)) throw new Error(`[${p}] fragment shader failed to compile:\nERROR: 0:12: 'dyn_index' : function already has a body`);
      log.push(`finalize ${p}`);
    },
    probe: (p) => {
      log.push(`probe ${p}`);
      if (fails.draw?.includes(p)) throw new Error("its first draw raised INVALID_OPERATION (the link had reported success)");
    },
    discard: (p) => log.push(`discard ${p}`),
  };
  return { log, compiler };
}

const spec = (label: string) => ({ label, vs: "vs", fs: "fs" });
const OPTIONS: BuildOptions = { parallel: true, maxInFlight: 8, maxPrewarm: 8, finalizePerPump: 8, backend: BACKEND };

function pumped<P>(builds: ProgramBuilds<P>, times = 4): void {
  for (let i = 0; i < times; i++) builds.pump();
}

describe("a program that fails to build", () => {
  test("an optional one is given up: nothing is thrown, the others build, and it is never asked for again", () => {
    const d = fakeDriver({ compile: ["heat"] });
    const failed: string[] = [];
    const builds = new ProgramBuilds(d.compiler, { ...OPTIONS, onFail: (f) => failed.push(`${f.label}|${f.required}|${f.fatal}|${f.error.split("\n")[0]}`) });
    const ready: string[] = [];
    const heat = builds.add(spec("heat"), (p) => ready.push(p));
    const scene = builds.add(spec("scene"), (p) => ready.push(p));
    builds.wantAll();
    pumped(builds);
    expect(heat.state).toBe("failed");
    expect(heat.failed).toBe(true);
    expect(heat.ready).toBe(false);
    expect(heat.error).toContain("failed to compile");
    expect(scene.ready).toBe(true);
    expect(ready).toEqual(["scene"]);
    expect(failed).toEqual(["heat|false|false|[heat] fragment shader failed to compile:"]);
    expect(d.log).toContain("discard heat");
    // Asking again: no program, no miss (a frame without it is whole), nothing queued, no second attempt.
    const misses = builds.misses;
    expect(heat.get()).toBeNull();
    expect(heat.program).toBeNull();
    expect(builds.misses).toBe(misses);
    builds.wantAll();
    builds.prewarmAll();
    pumped(builds);
    expect(d.log.filter((l) => l === "start heat")).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(builds.idle).toBe(true);
    expect(builds.waiting).toBe(0);
    // The loading bar's count: a build given up is done with.
    expect(builds.progress()).toEqual({ ready: 2, wanted: 2, total: 2, building: "" });
    expect(builds.failures().map((f) => f.label)).toEqual(["heat"]);
  });

  test("a required one stops the game: pump throws an error that names the program and the backend", () => {
    const d = fakeDriver({ compile: ["occlusion"] });
    const builds = new ProgramBuilds(d.compiler, OPTIONS);
    builds.add(spec("occlusion"), () => {}, true, true);
    builds.add(spec("scene"), () => {}, true, true);
    builds.wantAll();
    let thrown: unknown = null;
    try {
      pumped(builds);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(ProgramFailedError);
    const err = thrown as ProgramFailedError;
    expect(err.label).toBe("occlusion");
    expect(err.backend).toBe(BACKEND);
    expect(err.message).toContain('"occlusion"');
    expect(err.message).toContain(BACKEND);
    expect(err.message).toContain("'dyn_index' : function already has a body");
    // It keeps saying so (a frame is never drawn without it).
    expect(() => builds.pump()).toThrow(ProgramFailedError);
  });

  test("a program with an alternative is fatal only when both failed (a weather-free copy and the full program)", () => {
    const pair = (fails: string[]) => {
      const d = fakeDriver({ compile: fails });
      const builds = new ProgramBuilds(d.compiler, OPTIONS);
      const full = builds.add(spec("scene"), () => {}, true, true);
      const clear = builds.add(spec("scene:clear"), () => {}, true, true);
      full.alternative = clear;
      clear.alternative = full;
      builds.wantAll();
      return { builds, full, clear };
    };
    const one = pair(["scene:clear"]);
    pumped(one.builds);
    expect(one.clear.failed).toBe(true);
    expect(one.full.ready).toBe(true);
    const other = pair(["scene"]);
    pumped(other.builds);
    expect(other.full.failed).toBe(true);
    expect(other.clear.ready).toBe(true);
    const both = pair(["scene", "scene:clear"]);
    expect(() => pumped(both.builds)).toThrow(/"scene(:clear)?" failed on ANGLE/);
  });

  test("without parallel compilation a failed build is a state too (one blocking build a pump)", () => {
    const d = fakeDriver({ compile: ["b"] });
    const builds = new ProgramBuilds(d.compiler, { ...OPTIONS, parallel: false });
    const [a, b, c] = ["a", "b", "c"].map((l) => builds.add(spec(l)));
    builds.wantAll();
    pumped(builds, 3);
    expect([a!.state, b!.state, c!.state]).toEqual(["ready", "failed", "ready"]);
  });
});

describe("a program's first draw (the probe)", () => {
  test("is made once per program, after it is linked and set up, before it may draw", () => {
    const d = fakeDriver();
    const order: string[] = [];
    const builds = new ProgramBuilds(
      { ...d.compiler, finalize: (p) => order.push(`finalize ${p}`), probe: (p) => order.push(`probe ${p}`) },
      OPTIONS,
    );
    const a = builds.add(spec("a"), (p) => order.push(`setup ${p} (${a.ready ? "ready" : "not ready"})`));
    a.get();
    pumped(builds);
    expect(order).toEqual(["finalize a", "setup a (not ready)", "probe a"]);
    expect(a.ready).toBe(true);
    // Never again: not per frame, not when it is asked for.
    for (let i = 0; i < 10; i++) {
      a.get();
      builds.pump();
    }
    expect(order.filter((l) => l.startsWith("probe"))).toHaveLength(1);
  });

  test("a draw that raises a GL error is a failed build, though the link reported success", () => {
    const d = fakeDriver({ draw: ["occlusion", "weather-rain"] });
    const failed: string[] = [];
    const builds = new ProgramBuilds(d.compiler, { ...OPTIONS, onFail: (f) => failed.push(f.label) });
    const rain = builds.add(spec("weather-rain"));
    rain.get();
    pumped(builds);
    expect(rain.failed).toBe(true);
    expect(rain.error).toContain("first draw raised INVALID_OPERATION");
    expect(d.log).toContain("finalize weather-rain");
    expect(failed).toEqual(["weather-rain"]);
    builds.add(spec("occlusion"), () => {}, true, true).get();
    expect(() => pumped(builds)).toThrow(/"occlusion" failed on ANGLE[^\n]*Direct3D11[^\n]*\n[^\n]*first draw raised INVALID_OPERATION/);
  });

  test("in play it is made only where the options say a first draw costs nothing (probeInPlay)", () => {
    const d = fakeDriver();
    const builds = new ProgramBuilds(d.compiler, { ...OPTIONS, probeInPlay: false });
    const first = builds.add(spec("first"));
    const later = builds.add(spec("later"));
    first.get();
    pumped(builds);
    builds.markBooted();
    builds.prewarmAll();
    pumped(builds);
    expect([first.ready, later.ready]).toEqual([true, true]);
    expect(d.log.filter((l) => l.startsWith("probe"))).toEqual(["probe first"]);
    // (By default a probe is made whenever a program is built.)
    const e = fakeDriver();
    const always = new ProgramBuilds(e.compiler, OPTIONS);
    always.add(spec("first")).get();
    always.add(spec("later"));
    pumped(always);
    always.markBooted();
    always.prewarmAll();
    pumped(always);
    expect(e.log.filter((l) => l.startsWith("probe"))).toEqual(["probe first", "probe later"]);
  });

  test("a lost context is not a failed program: the error passes through and nothing is given up", () => {
    const d = fakeDriver({ lost: ["scene"] });
    const failed: string[] = [];
    const builds = new ProgramBuilds(d.compiler, { ...OPTIONS, onFail: (f) => failed.push(f.label) });
    const scene = builds.add(spec("scene"), () => {}, true, true);
    scene.get();
    expect(() => pumped(builds)).toThrow(ContextLostError);
    expect(scene.failed).toBe(false);
    expect(failed).toEqual([]);
    expect(builds.failures()).toEqual([]);
  });
});

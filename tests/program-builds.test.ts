import { describe, expect, test } from "bun:test";
import { ProgramBuilds, type ProgramCompiler } from "../src/render/program-builds";

/** A fake driver: a program completes when the test says so. */
function fakeDriver() {
  const started: string[] = [];
  const done = new Set<string>();
  const finalized: string[] = [];
  const compiler: ProgramCompiler<string> = {
    start: (spec) => (started.push(spec.label), spec.label),
    isComplete: (p) => done.has(p),
    finalize: (p) => {
      if (p === "broken") throw new Error("[broken] fragment shader failed to compile");
      finalized.push(p);
    },
  };
  return { started, done, finalized, compiler };
}

const spec = (label: string) => ({ label, vs: "vs", fs: "fs" });

describe("program builds", () => {
  test("nothing is built until wanted; a few at a time; set up only once the driver is done", () => {
    const d = fakeDriver();
    const builds = new ProgramBuilds(d.compiler, { parallel: true, maxInFlight: 2, maxPrewarm: 1, finalizePerPump: 8 });
    const ready: string[] = [];
    const [a, b, c] = ["a", "b", "c"].map((l) => builds.add(spec(l), (p) => ready.push(p)));
    builds.add(spec("unused"));
    builds.pump();
    expect(d.started).toEqual([]);
    expect(a!.get()).toBeNull();
    b!.get();
    c!.get();
    builds.pump();
    expect(d.started).toEqual(["a", "b"]);
    expect(builds.waiting).toBe(3);
    d.done.add("b");
    builds.pump();
    expect(ready).toEqual(["b"]);
    expect(d.started).toEqual(["a", "b", "c"]);
    expect(b!.get()).toBe("b");
    expect(a!.ready).toBe(false);
    d.done.add("a");
    d.done.add("c");
    builds.pump();
    expect(ready).toEqual(["b", "a", "c"]);
    expect(builds.waiting).toBe(0);
    expect(builds.progress()).toEqual({ ready: 3, wanted: 3, total: 4, building: "" });
  });

  test("pre-warm runs after the first frame, fewer at a time, and a want jumps the queue", () => {
    const d = fakeDriver();
    const builds = new ProgramBuilds(d.compiler, { parallel: true, maxInFlight: 3, maxPrewarm: 1, finalizePerPump: 8 });
    const first = builds.add(spec("first"));
    const [p1, p2, p3] = ["p1", "p2", "p3"].map((l) => builds.add(spec(l)));
    first.get();
    builds.pump();
    d.done.add("first");
    builds.pump();
    builds.markBooted();
    builds.prewarmAll();
    builds.pump();
    expect(d.started).toEqual(["first", "p1"]);
    // p3 is needed now: it goes before p2, and more may build at once while it waits.
    expect(p3!.get()).toBeNull();
    builds.pump();
    expect(d.started).toEqual(["first", "p1", "p3", "p2"]);
    expect(first.firstFrame).toBe(true);
    expect(p3!.firstFrame).toBe(false);
    for (const l of ["p1", "p2", "p3"]) d.done.add(l);
    builds.pump();
    expect([p1, p2, p3].every((p) => p!.ready)).toBe(true);
    expect(builds.idle).toBe(true);
  });

  test("without parallel compilation: one blocking build a frame; a failed build the game needs throws", () => {
    const d = fakeDriver();
    const builds = new ProgramBuilds(d.compiler, { parallel: false, maxInFlight: 4, maxPrewarm: 2, finalizePerPump: 8 });
    builds.add(spec("x"));
    // (Required: tests/program-failures.test.ts has the optional ones, which are given up without a throw.)
    builds.add(spec("broken"), () => {}, true, true);
    builds.wantAll();
    builds.pump();
    expect(d.finalized).toEqual(["x"]);
    expect(() => builds.pump()).toThrow("failed to compile");
  });
});

describe("loading screen", () => {
  test("says how many of the first frame's shaders are built, and the bar never passes the end", async () => {
    const { loadFraction, shaderStep } = await import("../src/ui/loading-screen");
    expect(shaderStep(0, 0)).toBe("Compiling shaders…");
    expect(shaderStep(12, 20)).toBe("Compiling shaders 12/20…");
    expect(shaderStep(20, 20)).toBe("Drawing the first frame…");
    expect(loadFraction(0, 0, 0)).toBe(0);
    expect(loadFraction(1, 0, 20)).toBeCloseTo(0.25);
    expect(loadFraction(1, 10, 20)).toBeGreaterThan(0.5);
    expect(loadFraction(1, 20, 20)).toBeLessThan(1);
  });
});

describe("level distance field, deferred", () => {
  test("built a band at a time gives the same texels as built at once", async () => {
    const { buildDistances, LevelTextures, WALLDIST_RES } = await import("../src/render/level-textures");
    const { parseMap } = await import("../src/sim/map-parser");
    const { DUST_YARD } = await import("../src/maps/dust-yard");
    const map = parseMap(DUST_YARD);
    const whole = new Uint8Array(map.w * WALLDIST_RES * map.h * WALLDIST_RES * 4);
    buildDistances(map, whole);
    const gl = new Proxy({}, { get: (_t, k) => (typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? 1 : () => ({})) }) as WebGL2RenderingContext;
    const level = new LevelTextures(gl, map, { deferDistances: true });
    expect(level.complete).toBe(false);
    let slices = 0;
    let t = 0;
    while (!level.buildSome(t + 1, () => t++)) slices++;
    expect(slices).toBeGreaterThan(1);
    expect(level.complete).toBe(true);
    expect((level as unknown as { distData: Uint8Array }).distData).toEqual(whole);
  });
});

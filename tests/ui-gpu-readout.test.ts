import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT, registerDebug } from "../src/client/debug-ext";
import { GPU_READ_EVERY, GpuReadout, gpuLines } from "../src/ui/gpu-readout";

/** What a test registered under `__scrim.ext`: taken out after it, so nothing of it is there for the next test file. */
const registered: (() => void)[] = [];

/** A stand-in for the perf track's __scrim.ext.perf helpers. */
function fakePerf(supported = true) {
  const calls: string[] = [];
  const t = { frames: 0, total: 0, passes: {} as Record<string, number> };
  registered.push(
    registerDebug("perf", {
      gpu: (on: boolean) => {
        calls.push(`gpu:${on}`);
        return { supported, enabled: on && supported };
      },
      timings: () => ({ ...t, passes: { ...t.passes } }),
      reset: () => {
        calls.push("reset");
      },
    }),
  );
  return { calls, t };
}

afterEach(() => {
  for (const release of registered.splice(0)) release();
  expect(DEBUG_EXT.perf).toBeUndefined();
});

describe("GPU readout (stats card)", () => {
  test("without the perf helpers it shows nothing and touches nothing", () => {
    // No track at all (a page whose renderer has no timer), and a track with nothing in it.
    const bare = new GpuReadout();
    bare.update(0.016, true);
    expect(bare.state).toBeNull();
    registered.push(registerDebug("perf", {}));
    const r = new GpuReadout();
    r.update(0.016, true);
    expect(r.state).toBeNull();
  });

  test("the timer runs only while the card shows", () => {
    const { calls } = fakePerf();
    const r = new GpuReadout();
    r.update(0.016, false);
    expect(calls).toEqual([]);
    r.update(0.016, true);
    expect(calls).toContain("gpu:true");
    expect(r.state).toBe("waiting");
    r.update(0.016, false);
    expect(calls.at(-2)).toBe("gpu:false");
    expect(r.state).toBeNull();
  });

  test("the first reading comes as soon as frames are timed, then every GPU_READ_EVERY seconds, slowest pass first", () => {
    const { calls, t } = fakePerf();
    const r = new GpuReadout();
    r.update(0.016, true);
    r.update(0.016, true);
    expect(r.state).toBe("waiting");
    Object.assign(t, { frames: 4, total: 3.1, passes: { scene: 1.2, bloom: 0.9, occlusion: 1.0 } });
    r.update(0.016, true);
    expect(r.state).toEqual({ total: 3.1, frames: 4, passes: [["scene", 1.2], ["occlusion", 1.0], ["bloom", 0.9]] });
    const resets = calls.filter((c) => c === "reset").length;
    t.total = 5;
    r.update(GPU_READ_EVERY / 2, true);
    expect((r.state as { total: number }).total).toBe(3.1);
    r.update(GPU_READ_EVERY / 2, true);
    expect((r.state as { total: number }).total).toBe(5);
    expect(calls.filter((c) => c === "reset").length).toBe(resets + 1);
  });

  test("a GPU without timer queries says so once", () => {
    fakePerf(false);
    const r = new GpuReadout();
    r.update(0.016, true);
    expect(r.state).toBe("none");
    r.update(1, true);
    expect(r.state).toBe("none");
  });

  test("dispose stops a timer the card started", () => {
    const { calls } = fakePerf();
    const r = new GpuReadout();
    r.update(0.016, true);
    r.dispose();
    expect(calls.at(-1)).toBe("gpu:false");
  });

  test("lines: short pass names, three to a line, the six slowest", () => {
    const lines = gpuLines({
      total: 4,
      frames: 10,
      passes: [["scene", 1.5], ["composite", 0.8], ["occlusion", 0.5], ["entities", 0.4], ["bloom", 0.3], ["afterimage", 0.2], ["glow", 0.1]],
    });
    expect(lines).toEqual(["  scene 1.50  comp  0.80  occl  0.50", "  ents  0.40  bloom 0.30  after 0.20"]);
  });
});

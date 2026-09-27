import { describe, expect, test } from "bun:test";
import type { GL } from "../src/render/gl";
import { GpuTimer } from "../src/render/gpu-timer";

const TIME_ELAPSED = 0x88bf;
const DISJOINT = 0x8fbb;
const AVAILABLE = 0x8867;
const RESULT = 0x8866;

/** A fake WebGL2 context with the timer-query extension: each query "takes" the next duration (ns) given. */
function fakeGl(opts: { ext?: boolean; durations?: number[] } = {}) {
  const calls: string[] = [];
  const durations = [...(opts.durations ?? [])];
  let id = 0;
  let available = true;
  let disjoint = false;
  const results = new Map<number, number>();
  const gl = {
    QUERY_RESULT_AVAILABLE: AVAILABLE,
    QUERY_RESULT: RESULT,
    getExtension: (name: string) => (name === "EXT_disjoint_timer_query_webgl2" && opts.ext !== false ? { TIME_ELAPSED_EXT: TIME_ELAPSED, GPU_DISJOINT_EXT: DISJOINT } : null),
    createQuery: () => {
      calls.push("create");
      return { id: ++id };
    },
    deleteQuery: () => calls.push("delete"),
    beginQuery: (_t: number, q: { id: number }) => {
      calls.push("begin");
      results.set(q.id, durations.shift() ?? 0);
    },
    endQuery: () => calls.push("end"),
    getParameter: (p: number) => (p === DISJOINT ? disjoint : null),
    getQueryParameter: (q: { id: number }, p: number) => (p === AVAILABLE ? available : results.get(q.id)),
  };
  return {
    gl: gl as unknown as GL,
    calls,
    setAvailable: (v: boolean) => (available = v),
    setDisjoint: (v: boolean) => (disjoint = v),
  };
}

function frame(t: GpuTimer, passes: Parameters<GpuTimer["begin"]>[0][]): void {
  t.beginFrame();
  for (const p of passes) t.begin(p);
  t.endFrame();
}

describe("GPU pass timer", () => {
  test("costs nothing while off: no GL calls at all", () => {
    const f = fakeGl();
    const t = new GpuTimer(f.gl);
    frame(t, ["occlusion", "scene", "composite"]);
    t.poll();
    expect(f.calls).toEqual([]);
    expect(t.summary().frames).toBe(0);
  });

  test("times each pass in turn and averages per pass over the frames", () => {
    const f = fakeGl({ durations: [1e6, 3e6, 0.5e6, 2e6, 5e6, 1.5e6] });
    const t = new GpuTimer(f.gl);
    t.enabled = true;
    frame(t, ["occlusion", "scene", "composite"]);
    frame(t, ["occlusion", "scene", "composite"]);
    t.poll();
    const s = t.summary();
    expect(s.frames).toBe(2);
    expect(s.passes.occlusion).toBeCloseTo(1.5);
    expect(s.passes.scene).toBeCloseTo(4);
    expect(s.passes.composite).toBeCloseTo(1);
    expect(s.total).toBeCloseTo(6.5);
    expect(s.passes.bloom).toBeUndefined();
    // Queries never nest: every begin is closed before the next one opens.
    let open = 0;
    for (const c of f.calls) {
      if (c === "begin") open++;
      if (c === "end") open--;
      expect(open === 0 || open === 1).toBe(true);
    }
    expect(open).toBe(0);
  });

  test("waits for results, drops disjoint frames, reuses its queries, frees them when turned off", () => {
    const f = fakeGl({ durations: [2e6, 2e6, 2e6] });
    const t = new GpuTimer(f.gl);
    t.enabled = true;
    f.setAvailable(false);
    frame(t, ["scene"]);
    t.poll();
    expect(t.summary().frames).toBe(0);
    f.setAvailable(true);
    t.poll();
    expect(t.summary().frames).toBe(1);
    f.setDisjoint(true);
    frame(t, ["scene"]);
    t.poll();
    expect(t.summary().frames).toBe(1);
    expect(t.dropped).toBe(1);
    f.setDisjoint(false);
    frame(t, ["scene"]);
    t.poll();
    expect(f.calls.filter((c) => c === "create")).toHaveLength(1);
    t.enabled = false;
    expect(f.calls.filter((c) => c === "delete")).toHaveLength(1);
  });

  test("without the extension it stays off", () => {
    const f = fakeGl({ ext: false });
    const t = new GpuTimer(f.gl);
    t.enabled = true;
    expect(t.supported).toBe(false);
    expect(t.enabled).toBe(false);
    frame(t, ["scene"]);
    expect(f.calls).toEqual([]);
  });
});

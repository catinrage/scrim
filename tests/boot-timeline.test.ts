import { describe, expect, test } from "bun:test";
import { BootTimeline, type ProgramTiming } from "../src/client/boot/timeline";
import { GpuMemory, texelBytes } from "../src/render/gpu-memory";
import { bootOverlayHtml } from "../src/ui/boot-overlay";

function clock(start = 100) {
  let t = start;
  const marks: string[] = [];
  return {
    advance: (ms: number) => (t += ms),
    marks,
    now: () => t,
    mark: (name: string) => marks.push(name),
    measure: (name: string) => marks.push(`measure ${name}`),
  };
}

const program = (label: string, submittedAt: number, completedAt: number, readyAt: number, firstFrame = true): ProgramTiming => ({
  label,
  submittedAt,
  submitMs: 1,
  completedAt,
  readyAt,
  finalizeMs: 0.5,
  firstFrame,
});

describe("boot timeline", () => {
  test("times steps (overlapping ones too) and marks them for DevTools", () => {
    const c = clock();
    const boot = new BootTimeline(c);
    boot.begin("shaders");
    c.advance(10);
    expect(boot.run("map", () => (c.advance(40), 7))).toBe(7);
    c.advance(5);
    boot.end("shaders");
    boot.end("never-begun");
    const r = boot.report();
    expect(r.bundleMs).toBe(100);
    expect(r.steps).toEqual([
      { name: "shaders", startMs: 100, ms: 55 },
      { name: "map", startMs: 110, ms: 40 },
    ]);
    expect(c.marks).toContain("boot:map:start");
    expect(c.marks).toContain("measure boot:map");
  });

  test("a step still running reports −1", () => {
    const c = clock();
    const boot = new BootTimeline(c);
    boot.begin("level");
    expect(boot.report().steps[0]!.ms).toBe(-1);
  });

  test("programs: the slowest first, the first frame's done when all of them are ready", () => {
    const boot = new BootTimeline(clock());
    const programs = [
      program("scene", 0, 900, 950),
      program("bloom", 0, 20, 950),
      program("entity:grenade", 1000, 1600, 1700, false),
      program("entity:drone", -1, -1, -1, false),
    ];
    const r = boot.report({ programs });
    expect(r.programs.total).toBe(4);
    expect(r.programs.ready).toBe(3);
    expect(r.programs.firstFrame).toBe(2);
    expect(r.programs.firstFrameDoneMs).toBe(950);
    expect(r.programs.allDoneMs).toBeNull();
    expect(r.programs.slowest.map((p) => [p.label, p.ms])).toEqual([
      ["scene", 900],
      ["entity:grenade", 600],
      ["bloom", 20],
    ]);
  });

  test("long tasks, the heap's peak and the first frame (once)", () => {
    const c = clock();
    const boot = new BootTimeline(c);
    boot.longTask(120);
    boot.longTask(60);
    boot.sampleHeap(50 * 1024 * 1024);
    boot.sampleHeap(null);
    c.advance(2000);
    boot.markFirstFrame();
    c.advance(500);
    boot.markFirstFrame();
    const r = boot.report({ heapBytes: 30 * 1024 * 1024 });
    expect(r.longTasks).toEqual({ count: 2, totalMs: 180, maxMs: 120 });
    expect(r.heap).toEqual({ usedMB: 30, peakMB: 50 });
    expect(r.firstFrameMs).toBe(2100);
    expect(new BootTimeline(clock()).report().heap).toBeNull();
  });

  test("the overlay shows the GPU strings first, escaped", () => {
    const boot = new BootTimeline(clock());
    const html = bootOverlayHtml(boot.report({ gl: { renderer: "ANGLE (NVIDIA, <RTX> Direct3D11)", vendor: "Google Inc. (NVIDIA)", parallelCompile: true } }));
    expect(html.startsWith('<p class="boot-gpu">ANGLE (NVIDIA, &lt;RTX&gt; Direct3D11)</p>')).toBe(true);
    expect(html).toContain("Google Inc. (NVIDIA) · parallel shader compile on");
  });
});

describe("GPU memory accounting", () => {
  test("bytes per texel: sized formats, unsized ones by format and type", () => {
    expect(texelBytes(0x881a)).toBe(8); // RGBA16F
    expect(texelBytes(0x8814)).toBe(16); // RGBA32F
    expect(texelBytes(0x822d)).toBe(2); // R16F
    expect(texelBytes(0x81a6)).toBe(4); // DEPTH_COMPONENT24
    expect(texelBytes(0x1908, 0x1908, 0x1401)).toBe(4); // RGBA, UNSIGNED_BYTE
  });

  test("re-allocating an object replaces its bytes; freeing gives them back; the peak stays", () => {
    const mem = new GpuMemory();
    const tex = {};
    const buf = {};
    mem.set(tex, "textures", 1000);
    mem.set(buf, "buffers", 200);
    mem.set(tex, "textures", 4000);
    expect(mem.snapshot()).toEqual({ textures: 4000, renderbuffers: 0, buffers: 200, total: 4200, peak: 4200 });
    mem.free(tex);
    mem.free(tex);
    mem.setDrawingBuffer(10, 10);
    expect(mem.snapshot()).toEqual({ textures: 400, renderbuffers: 0, buffers: 200, total: 600, peak: 4200 });
  });
});

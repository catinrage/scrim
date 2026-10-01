import { describe, expect, test } from "bun:test";
import type { Post } from "../desktop/boot-run";
import { frameLines, gpuErrors, matrixTable, problems, setupLines, shortRenderer, summarise } from "../desktop/run-summary";

const programs = { total: 56, ready: 56, failed: 0, firstFrame: 22, allDoneMs: 4100, slowest: [] };
const report = (renderer: string) => ({ gl: { renderer, vendor: "Google Inc. (NVIDIA)", parallelCompile: false }, firstFrameMs: 2200, steps: [], longTasks: { count: 0, totalMs: 0, maxMs: 0 }, programs });
const VULKAN = "ANGLE (NVIDIA, Vulkan 1.4.325 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA)";
const stats = (fps: number) => ({ frames: 400, fps, meanMs: 1000 / fps, p50Ms: 1000 / fps, p99Ms: 2000 / fps, maxMs: 3000 / fps });
const gpuFrame = { frames: 90, totalMs: 10.65, medianMs: 10.2, passes: { scene: 3.35 }, width: 1762, height: 953, renderScale: 0.9, ticks: 2, dpr: 1.5 };
const display = { refreshHz: 165, width: 1707, height: 1067, scale: 1.5 };
const window = { width: 1359, height: 733, maximized: false, fullScreen: false, focused: false };

/** A run as the app posts it: on software compositing (what `--use-angle=vulkan` alone gave), or composited on the GPU. */
function run(o: { fps: number; panel: number; pause: number; software: boolean }): Post[] {
  return [
    { stage: "first-frame", report: report(VULKAN), sinceLaunchMs: 2450 },
    { stage: "all", report: report(VULKAN), sinceLaunchMs: 4380 },
    { stage: "frames", display, window, match: stats(o.fps), gpu: gpuFrame, panel: stats(o.panel), pause: stats(o.pause), notes: [], trace: null },
    {
      stage: "gpu",
      features: { gpu_compositing: o.software ? "disabled_software" : "enabled", webgl: o.software ? "enabled_readback" : "enabled" },
      info: { auxAttributes: { skiaBackendType: "GaneshGL", overlayInfo: { directComposition: !o.software } } },
      page: [
        "## Log Messages",
        "* [30916:1001/225446.954:ERROR:ui\\gl\\egl_util.cc:92] : EGL Driver message (Error) eglCreateWindowSurface: Internal Vulkan error (-1000000001)",
        "* [30916:1001/225447.039:ERROR:gpu\\command_buffer\\service\\gl_utils.cc:430] : GPU stall due to ReadPixels",
        "* [30916:1001/225454.538:ERROR:gpu\\command_buffer\\service\\gl_utils.cc:430] : GPU stall due to ReadPixels (this message will no longer repeat)",
        "* GpuProcessHost: The info collection GPU process exited normally. Everything is okay.",
      ].join("\n"),
    },
    { stage: "done" },
  ];
}

describe("a test run in a few figures (desktop/run-summary.ts)", () => {
  test("the renderer string, short: the GPU and the API", () => {
    expect(shortRenderer(VULKAN)).toBe("RTX 3070 Laptop GPU, Vulkan");
    expect(shortRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("RTX 3070 Laptop GPU, Direct3D11");
    expect(shortRenderer("ANGLE (Intel, Intel(R) UHD Graphics (0x00004626) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("Intel(R) UHD Graphics, Direct3D11");
    expect(shortRenderer("ANGLE (Intel, Intel(R) UHD Graphics, OpenGL 4.6)")).toBe("Intel(R) UHD Graphics, OpenGL");
    expect(shortRenderer("Mesa llvmpipe")).toBe("Mesa llvmpipe");
  });

  test("the GPU process's errors are read from chrome://gpu's log, each once", () => {
    const errors = gpuErrors(run({ fps: 30, panel: 15, pause: 6, software: true }).find((p) => p.stage === "gpu")!.page!);
    expect(errors).toEqual(["EGL Driver message (Error) eglCreateWindowSurface: Internal Vulkan error (-1000000001)", "GPU stall due to ReadPixels"]);
    expect(gpuErrors("")).toEqual([]);
  });

  test("a run composited in software: said so, and failed for presenting slowly with the GPU idle", () => {
    const posts = run({ fps: 30.5, panel: 15, pause: 6, software: true });
    const s = summarise(posts);
    expect(s.gpu).toBe("RTX 3070 Laptop GPU, Vulkan");
    expect(s.compositing).toBe("software (disabled_software; WebGL enabled_readback)");
    expect([s.firstFrameS, s.allBuiltS, s.refreshHz, s.gpuMs]).toEqual([2.45, 4.38, 165, 10.65]);
    expect(s.drawn).toBe("1762×953 (scale 0.90)");
    expect(frameLines(s)[0]).toContain("30.5 fps in the match");
    expect(frameLines(s)[0]).toContain("on a 165 Hz display; 15 fps with the sandbox panel open, 6 fps under the pause menu");
    expect(frameLines(s)[1]).toBe("GPU: 10.65 ms per frame, drawn at 1762×953 (scale 0.90)");
    expect(setupLines(s)[0]).toBe("Chromium composites the window in software (disabled_software; WebGL enabled_readback)");
    expect(setupLines(s)[1]).toContain("eglCreateWindowSurface");
    const wrong = problems(posts);
    expect(wrong.length).toBe(2);
    expect(wrong[0]).toContain("31 fps on a 165 Hz display");
    expect(wrong[1]).toBe("the window is composited in software (gpu_compositing: disabled_software)");
  });

  test("a run composited on the GPU at the display's rate: nothing wrong", () => {
    const posts = run({ fps: 164.8, panel: 163, pause: 160, software: false });
    expect(summarise(posts).compositing).toBe("GPU, GaneshGL, DComp");
    expect(setupLines(summarise(posts))[0]).toBe("Chromium composites the window on the GPU, GaneshGL, DComp");
    expect(problems(posts)).toEqual([]);
  });

  test("a run that drew no frame, built too few programs or counted no frames is named", () => {
    expect(problems([])).toEqual(["no first frame", "not every program was built"]);
    const short = run({ fps: 165, panel: 165, pause: 165, software: false }).map((p) => (p.stage === "all" ? { ...p, report: { ...p.report!, programs: { ...programs, ready: 54 } } } : p));
    expect(problems(short)).toEqual(["2 of 56 programs were not built"]);
    expect(problems(run({ fps: 165, panel: 165, pause: 165, software: false }).filter((p) => p.stage !== "frames"))).toEqual(["no frames were counted"]);
  });

  test("what the boot report says failed fails the run too: the error screen, a failed program, a GL error", () => {
    const good = run({ fps: 165, panel: 165, pause: 165, software: false });
    const failure = { label: "entity:soldier", error: "link failed:\n  C9999", required: true, fatal: false };
    const withReport = good.map((p) => (p.stage === "all" ? { ...p, report: { ...p.report!, failures: [failure], glErrors: [{ error: "INVALID_OPERATION", where: "scene", count: 3 }] } } : p));
    const wrong = problems(withReport as Post[]);
    expect(wrong.length).toBe(2);
    expect(wrong[0]).toContain('shader program "entity:soldier" failed');
    expect(wrong[1]).toBe("GL error INVALID_OPERATION at scene (3 times)");
    // The app stopped on its error screen before a first frame.
    const stopped: Post[] = [{ stage: "fatal", fatal: "WebGL2 is not available", report: null }, { stage: "done" }];
    expect(problems(stopped)).toEqual(["the app stopped on its error screen", "no first frame", "not every program was built"]);
  });

  test("the matrix: a row per configuration, frame rates from the warm run, load times cold / warm", () => {
    const warm = summarise(run({ fps: 30.5, panel: 15, pause: 6, software: true }));
    const table = matrixTable([
      { name: "vulkan", switches: "--use-angle=vulkan", cold: { ...warm, firstFrameS: 13.7, allBuiltS: 20 }, warm },
      { name: "nothing drawn", switches: "", cold: null, warm: null },
    ]).split("\n");
    expect(table.length).toBe(4);
    expect(table[0]).toContain("| fps match |");
    expect(table[2]).toBe("| vulkan<br>`--use-angle=vulkan` | RTX 3070 Laptop GPU, Vulkan | software (disabled_software; WebGL enabled_readback) | 30.5 | 65.6 | 15.0 | 6.0 | 10.65 | 13.70 / 2.45 | 20.00 / 4.38 |");
    expect(table[3]).toBe("| nothing drawn | — | — | — | — | — | — | — | — / — | — / — |");
  });
});

/**
 * Failed programs and GL errors in the boot report (defect K4: client/boot/timeline.ts), and the tools failing on
 * them: the shot harness (tools/shot.ts through tools/scenarios/common.ts), the desktop app's boot check
 * (desktop/boot-check.ts) and the Windows Chrome load (tools/fxc-bench.ts) all ask `bootProblems`.
 */
import { describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { bootProblems, BootTimeline, type BootReport, type ProgramTiming } from "../src/client/boot/timeline";
import { bootOverlayHtml } from "../src/ui/boot-overlay";
import { openGame, renderProblems } from "../tools/scenarios/common";

const clock = (t = 100) => ({ now: () => t });

const program = (label: string, readyAt: number, extra: Partial<ProgramTiming> = {}): ProgramTiming => ({
  label,
  submittedAt: 0,
  submitMs: 1,
  completedAt: readyAt >= 0 ? readyAt - 5 : -1,
  readyAt,
  finalizeMs: 0.5,
  firstFrame: true,
  ...extra,
});

const FAILED = { label: "heat", required: false, fatal: false, error: "its first draw raised INVALID_OPERATION (the link had reported success)" };
const FATAL = { label: "occlusion", required: true, fatal: true, error: "[occlusion] fragment shader failed to compile:\nERROR: 0:12: 'dyn_index' : function already has a body" };

describe("the boot report carries what failed", () => {
  test("a clean boot: nothing failed, no GL error, not stopped", () => {
    const r = new BootTimeline(clock()).report({ programs: [program("scene", 900), program("composite", 950)], probed: 2 });
    expect(r.failures).toEqual([]);
    expect(r.glErrors).toEqual([]);
    expect(r.fatal).toBeNull();
    expect(r.programs.failed).toBe(0);
    expect(r.programs.probed).toBe(2);
    expect(bootProblems(r)).toEqual([]);
  });

  test("a failed program is done with: it is counted, named, and 'all programs' comes without it", () => {
    const programs = [program("scene", 900), program("heat", -1, { failedAt: 1200, firstFrame: false }), program("gas", 1500, { firstFrame: false })];
    const r = new BootTimeline(clock()).report({ programs, failures: [FAILED] });
    expect(r.programs.total).toBe(3);
    expect(r.programs.ready).toBe(2);
    expect(r.programs.failed).toBe(1);
    expect(r.programs.allDoneMs).toBe(1500);
    expect(r.failures).toEqual([FAILED]);
    // Still building: no 'all' yet.
    expect(new BootTimeline(clock()).report({ programs: [...programs, program("frost", -1)] }).programs.allDoneMs).toBeNull();
  });

  test("the programs built after the first frame are counted (none where everything is built behind the loading bar)", () => {
    const c = { t: 0, now: () => c.t };
    const boot = new BootTimeline(c);
    c.t = 1000;
    boot.markFirstFrame();
    const during = boot.report({ programs: [program("scene", 900), program("gas", 1500, { firstFrame: false }), program("heat", -1, { failedAt: 1600, firstFrame: false })] });
    expect(during.programs.afterFirstFrame).toBe(2);
    expect(boot.report({ programs: [program("scene", 900), program("gas", 950)] }).programs.afterFirstFrame).toBe(0);
  });

  test("a program's first draw is timed with it, and the draws' total", () => {
    const r = new BootTimeline(clock()).report({ programs: [program("scene", 900, { probeMs: 120 }), program("composite", 950, { probeMs: 3.26 })] });
    expect(r.programs.probeMs).toBe(123.3);
    expect(r.programs.slowest.map((p) => [p.label, p.probeMs])).toEqual([
      ["composite", 3.3],
      ["scene", 120],
    ]);
  });

  test("the problems, a line each: the stop, each failed program, each GL error", () => {
    const glErrors = [{ where: 'pass "occlusion"', error: "INVALID_OPERATION", count: 240 }];
    const r = new BootTimeline(clock()).report({ failures: [FATAL, FAILED], glErrors, fatal: 'The shader program "occlusion" failed on ANGLE (D3D11):\n[occlusion] fragment shader failed to compile' });
    expect(bootProblems(r)).toEqual([
      'the game stopped: The shader program "occlusion" failed on ANGLE (D3D11):',
      "shader program \"occlusion\" failed (required: the game cannot draw without it): [occlusion] fragment shader failed to compile: ERROR: 0:12: 'dyn_index' : function already has a body",
      'shader program "heat" failed (optional: its feature is skipped): its first draw raised INVALID_OPERATION (the link had reported success)',
      'GL error INVALID_OPERATION at pass "occlusion" (240 times)',
    ]);
    // A report from before these fields (an older build of the page): nothing to say.
    expect(bootProblems({} as BootReport)).toEqual([]);
    expect(bootProblems(null)).toEqual([]);
  });

  test("the ?boot=1 overlay lists them (escaped)", () => {
    const r = new BootTimeline(clock()).report({ programs: [program("heat", -1, { failedAt: 5 })], failures: [{ ...FAILED, error: "its first draw raised <INVALID_OPERATION>" }], glErrors: [{ where: 'pass "shock"', error: "INVALID_OPERATION", count: 2 }] });
    const html = bootOverlayHtml(r);
    expect(html).toContain("Failed");
    expect(html).toContain("heat");
    expect(html).toContain("its first draw raised &lt;INVALID_OPERATION&gt;");
    expect(html).toContain("pass &quot;shock&quot;");
    expect(html).toContain("1 failed");
    expect(bootOverlayHtml(new BootTimeline(clock()).report())).not.toContain("Failed");
  });
});

/** A Page that answers `__scrim.boot` with `report` (as JSON, as the harness asks), and records its navigations. */
function fakePage(report: Partial<BootReport> | null) {
  const calls: string[] = [];
  const page = {
    url: () => "http://localhost/?manual",
    goto: async (url: string) => {
      calls.push(`goto ${url}`);
      return null;
    },
    waitForFunction: async () => null,
    evaluate: async (expr: string) => {
      calls.push(expr.includes("__scrim.boot") ? "report" : expr.includes("readPixels") ? "warm" : "other");
      if (expr.includes("__scrim.boot")) return JSON.stringify(report);
      if (expr.includes("getElementById('fatal')")) return "";
      return 12;
    },
  };
  return { page: page as unknown as Page, calls };
}

describe("the shot harness reads them off the page", () => {
  test("renderProblems: the page's failed programs and GL errors; none on a clean page or one without a game", async () => {
    const bad = fakePage({ failures: [FAILED], glErrors: [{ where: "a frame (?gldebug=1 names the pass)", error: "INVALID_OPERATION", count: 1 }], fatal: null });
    expect(await renderProblems(bad.page)).toEqual([
      'shader program "heat" failed (optional: its feature is skipped): its first draw raised INVALID_OPERATION (the link had reported success)',
      "GL error INVALID_OPERATION at a frame (?gldebug=1 names the pass)",
    ]);
    expect(await renderProblems(fakePage({ failures: [], glErrors: [], fatal: null }).page)).toEqual([]);
    expect(await renderProblems(fakePage(null).page)).toEqual([]);
    const broken = { evaluate: async () => Promise.reject(new Error("the page crashed")) } as unknown as Page;
    expect(await renderProblems(broken)).toEqual([]);
  });

  test("leaving a page for another (reopen) checks the one being left: its errors would go with it", async () => {
    const realLog = console.log;
    const lines: string[] = [];
    const code = process.exitCode;
    console.log = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      const { page, calls } = fakePage({ failures: [FAILED], glErrors: [], fatal: null });
      await openGame(page, "http://localhost/?manual&map=test-yard");
      expect(calls.indexOf("report")).toBeLessThan(calls.findIndex((c) => c.startsWith("goto")));
      expect(lines.some((l) => l.includes('[shot] CHECK FAILED: shader program "heat" failed'))).toBe(true);
      expect(process.exitCode).toBe(1);
    } finally {
      console.log = realLog;
      // As it was: the harness's `fail` sets the process's exit code, which is this test run's here. (0 for "not
      // set": Bun keeps a set exit code when it is assigned undefined.)
      process.exitCode = code ?? 0;
    }
  });
});

describe("the desktop app's boot check reads the page's error screen too", () => {
  test("a page that stopped is reported at once, with the screen's text (tests/desktop-boot-report.test.ts has the report's global)", async () => {
    // (desktop/boot-report.ts runs in Electron's main process: read as text here.)
    const src = await Bun.file(new URL("../desktop/boot-report.ts", import.meta.url)).text();
    const script = /const READ_REPORT = "(.*)";/.exec(src)?.[1] ?? "";
    expect(script).toContain("document.getElementById('fatal')");
    expect(script).toContain("report: r || null, fatal");
    expect(src).toContain('stage: "fatal"');
    expect(await Bun.file(new URL("../src/index.html", import.meta.url)).text()).toContain('<section id="fatal"');
  });
});

describe("the shot harness's page options", () => {
  test("the scenario's map, no build-time probe and a heist as drawn, unless SHOT_QUERY says otherwise", async () => {
    const { pageQuery } = await import("../tools/scenarios/common");
    expect(pageQuery("", "dust-yard")).toBe("map=dust-yard&glprobe=0&shuffle=0");
    expect(pageQuery("bots=2v3", "dust-yard")).toBe("map=dust-yard&glprobe=0&shuffle=0&bots=2v3");
    expect(pageQuery("map=test-yard&ai=1", "dust-yard")).toBe("glprobe=0&shuffle=0&map=test-yard&ai=1");
    // A full check of every program on the harness's backend.
    expect(pageQuery("glprobe=1", "dust-valley")).toBe("map=dust-valley&shuffle=0&glprobe=1");
    expect(pageQuery("gldebug=1&glprobe=1&map=dust-yard", "dust-valley")).toBe("shuffle=0&gldebug=1&glprobe=1&map=dust-yard");
    // A run of a heist's own (sim/heist/shuffle.ts).
    expect(pageQuery("shuffle=7", "depot")).toBe("map=depot&glprobe=0&shuffle=7");
  });
});

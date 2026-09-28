/**
 * The live loop, measured (M6 performance pass): what a player sees — the
 * interval between animation frames — and what the page's JS costs per frame,
 * with the 3 v 3 fighting on its own at 1080p. `perf-live` samples it;
 * `perf-profile` records a CPU profile of it (Chrome DevTools protocol) and
 * prints the functions that take the most time.
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { js, PLACES, VIEW } from "./perf-kit";

/** Reload the page on the real-time loop (not ?manual) with `query`, and wait for the shaders. */
async function openLive(page: Page, query: string): Promise<void> {
  const url = new URL(page.url());
  const want = new URLSearchParams(`live&${query}`);
  const have = new URLSearchParams(url.search);
  if ([...want].every(([k, v]) => have.get(k) === v) && !have.has("manual")) return;
  url.search = `?${want}`;
  await page.goto(url.toString(), { waitUntil: "domcontentloaded" });
  await page.waitForFunction("window.__echo && window.__echo.ready", null, { timeout: 120_000, polling: 100 });
}

/**
 * Sample the live loop for `ms`: the interval between animation frames (what
 * the player sees), the JS time of each frame (Game.advance: sim, systems,
 * particles, frame building and GL submission) and the GPU passes.
 */
const SAMPLE_LIVE = (ms: number): string => `(async () => {
  const g = __echo.game; const perf = __echo.ext.perf;
  const js = []; const gaps = [];
  const advance = g.advance;
  g.advance = function (s, r) { const t0 = performance.now(); advance.call(this, s, r); js.push(performance.now() - t0); };
  perf.gpu(true); perf.reset();
  const until = performance.now() + ${ms};
  let last = 0;
  await new Promise((done) => { const tick = (now) => { if (last) gaps.push(now - last); last = now; if (now < until) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
  const gpu = perf.timings(); perf.gpu(false); delete g.advance;
  const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * f))] * 100) / 100; };
  const mean = (xs) => Math.round((xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)) * 100) / 100;
  return JSON.stringify({ frames: gaps.length, fps: Math.round(1000 / mean(gaps) * 10) / 10, frame: { mean: mean(gaps), p50: q(gaps, 0.5), p95: q(gaps, 0.95), max: q(gaps, 1) },
    js: { mean: mean(js), p50: q(js, 0.5), p95: q(js, 0.95), max: q(js, 1) }, gpu: { total: gpu.total, median: gpu.median, passes: gpu.passes },
    scale: g.renderer.renderScale, size: [g.renderer.width, g.renderer.height], counts: { lights: g.stats.lights, entities: g.stats.entities, particles: g.stats.particles } });
})()`;

/** Open the live 3 v 3 at 1080p, render scale pinned to 1 and adaptive resolution frozen; the roster's [name, id]. */
async function setupLive(page: Page): Promise<[string, number][]> {
  await openLive(page, "bots=2v3&ai=1");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const g = __echo.game; Object.assign(g.settings, { fogOfWar: true, godMode: true }); g.applySettings(); g.perf.cooldown = 1e9; g.renderer.renderScale = 1; })()`);
  return JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.map((s) => [s.name, s.id]))`)) as string) as [string, number][];
}

/** Restart at `time`, place the teams, top up the lights and particles (unless PERF_STRESS=0), let it run a moment. */
async function stageLive(page: Page, ids: [string, number][], time: "golden" | "night"): Promise<void> {
  await run(page, `(() => { __echo.game.restart(); __echo.timeOfDay(${js(time)}); })()`);
  for (const [name, id] of ids) {
    const at = PLACES[name];
    if (at) await run(page, `__echo.teleport(${at[0]}, ${at[1]}, ${id})`);
  }
  const stress = process.env.PERF_STRESS !== "0";
  await run(page, stress ? `__echo.ext.perf.stress({ lights: 16, particles: 3000, x: ${VIEW.x}, y: ${VIEW.y} })` : "__echo.ext.perf.stress(null)");
  await run(page, `__echo.ext.perf.settle(3000)`);
}

interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }[];
  samples: number[];
  timeDeltas: number[];
}

/** Top functions by self time and by total time (ms per frame). */
function printProfile(profile: CpuProfile, frames: number): void {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map<number, number>();
  profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const key = (id: number): string => {
    const f = byId.get(id)!.callFrame;
    return `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`;
  };
  const selfBy = new Map<string, number>();
  const totalBy = new Map<string, number>();
  for (const [id, ms] of self) {
    selfBy.set(key(id), (selfBy.get(key(id)) ?? 0) + ms);
    // Count each function once per sample stack (recursion).
    const seen = new Set<string>();
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const k = key(at);
      if (seen.has(k)) continue;
      seen.add(k);
      totalBy.set(k, (totalBy.get(k) ?? 0) + ms);
    }
  }
  const top = (m: Map<string, number>, n: number) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, ms]) => `  ${(ms / frames).toFixed(3).padStart(7)} ms/frame  ${k}`)
      .join("\n");
  console.log(`[perf-profile] self time, ${frames} frames:\n${top(selfBy, Number(process.env.PERF_TOP ?? 30))}`);
  console.log(`[perf-profile] total time:\n${top(totalBy, Number(process.env.PERF_TOP ?? 30))}`);
}

export const PERF_LIVE_SCENARIOS: Scenarios = {
  /**
   * The live loop at 1080p (render scale pinned to 1, adaptive resolution
   * frozen): the 3 v 3 fighting on its own (bots' AI, god mode for the player),
   * topped up to 16 lights and ~3,000 particles round the player, at golden
   * hour and at night. Run with SHOT_UNCAPPED=1 to see past the 60 Hz cap.
   */
  async "perf-live"(page, snap) {
    const ids = await setupLive(page);
    const report: Record<string, unknown> = {};
    for (const time of ["golden", "night"] as const) {
      await stageLive(page, ids, time);
      const r = JSON.parse((await run(page, SAMPLE_LIVE(6000))) as string) as Record<string, unknown>;
      console.log(`[perf-live] ${time}: ${JSON.stringify(r)}`);
      report[time] = r;
      await snap(`live-${time}`);
    }
    console.log(`[perf-live] REPORT ${JSON.stringify(report)}`);
    if (process.env.PERF_REPORT) await Bun.write(process.env.PERF_REPORT, JSON.stringify(report));
  },
  /**
   * A CPU profile of the live loop (PERF_TIME golden | night, PERF_STRESS=0 for
   * the fight alone): the functions with the most self time, and with the most
   * time including what they call.
   */
  async "perf-profile"(page) {
    const ids = await setupLive(page);
    await stageLive(page, ids, (process.env.PERF_TIME ?? "golden") as "golden" | "night");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
    const live = JSON.parse((await run(page, SAMPLE_LIVE(Number(process.env.PERF_MS ?? 5000)))) as string) as Record<string, unknown>;
    const { profile } = await cdp.send("Profiler.stop");
    console.log(`[perf-profile] ${JSON.stringify(live)}`);
    printProfile(profile as unknown as CpuProfile, live.frames as number);
  },
};

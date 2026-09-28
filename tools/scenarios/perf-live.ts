/**
 * The live loop, measured (M6 performance pass): what a player sees — the
 * interval between animation frames — and what the page's JS costs per frame,
 * with the 3 v 3 fighting on its own at 1080p. `perf-live` samples it;
 * `perf-profile` records a CPU profile of it (Chrome DevTools protocol) and
 * prints the functions that take the most time.
 */
import type { Page } from "playwright-core";
import { openGame, run, type Scenarios } from "./common";
import { js, PERF_QUERY, PLACES, VIEW } from "./perf-kit";
import { printProfile, type CpuProfile } from "./perf-profile";

/**
 * Reload the page on the real-time loop (not ?manual) with `query`, keeping its other options (the map: PLACES and
 * VIEW are Dust Yard's), and wait for the shaders and a first frame (common.ts openGame).
 */
async function openLive(page: Page, query: string): Promise<void> {
  const url = new URL(page.url());
  const want = new URLSearchParams(query);
  const have = url.searchParams;
  if ([...want].every(([k, v]) => have.get(k) === v) && !have.has("manual")) return;
  have.delete("manual");
  have.set("live", "");
  for (const [k, v] of want) have.set(k, v);
  await openGame(page, url.toString());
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
  // Hitches: frames over 50 ms, with the entity shaders drawn for the first time just before them.
  const seen = window.__seenShaders ??= new Set(); const fresh = []; const hitches = []; let frameNo = 0;
  // Every WebGL call slower than 20 ms: which one blocks, and in which pass.
  const slow = []; const proto = WebGL2RenderingContext.prototype; const saved = [];
  let pass = ""; const begin = g.renderer.timer.begin; g.renderer.timer.begin = function (p, d) { pass = p; return begin.call(this, p, d); };
  for (const name of Object.getOwnPropertyNames(proto)) {
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc || typeof desc.value !== "function") continue;
    const fn = desc.value; saved.push([name, fn]);
    proto[name] = function (...args) { const t = performance.now(); const r = fn.apply(this, args); const ms = performance.now() - t;
      if (ms > 20) slow.push({ frame: frameNo, call: name, ms: Math.round(ms), pass }); return r; };
  }
  const render = g.renderer.render;
  g.renderer.render = function (view) { for (const e of view.entities) { const k = e.shader + (e.additive ? "+" : "") + (e.depth ? "#" : ""); if (!seen.has(k)) { seen.add(k); fresh.push([frameNo, k]); } } return render.call(this, view); };
  const scales = []; let scale = g.renderer.renderScale;
  g.advance = function (s, r) { const t0 = performance.now(); advance.call(this, s, r); const ms = performance.now() - t0; js.push(ms); frameNo++;
    if (g.renderer.renderScale !== scale) { scale = g.renderer.renderScale; scales.push([Math.round(performance.now() - until + ${ms}), scale]); }
    if (ms > 50) hitches.push({ frame: frameNo, ms: Math.round(ms), fresh: fresh.filter(([f]) => f >= frameNo - 3).map(([, id]) => id) }); };
  perf.gpu(true); perf.reset();
  const until = performance.now() + ${ms};
  let last = 0;
  await new Promise((done) => { const tick = (now) => { if (last) gaps.push(now - last); last = now; if (now < until) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
  const gpu = perf.timings(); perf.gpu(false); delete g.advance; delete g.renderer.render; delete g.renderer.timer.begin;
  for (const [name, fn] of saved) proto[name] = fn;
  const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * f))] * 100) / 100; };
  const mean = (xs) => Math.round((xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)) * 100) / 100;
  return JSON.stringify({ frames: gaps.length, fps: Math.round(1000 / mean(gaps) * 10) / 10, frame: { mean: mean(gaps), p50: q(gaps, 0.5), p95: q(gaps, 0.95), max: q(gaps, 1) },
    js: { mean: mean(js), p50: q(js, 0.5), p95: q(js, 0.95), max: q(js, 1) }, gpu: { total: gpu.total, median: gpu.median, passes: gpu.passes },
    hitches, slow, scales, scale: g.renderer.renderScale, size: [g.renderer.width, g.renderer.height], counts: { lights: g.stats.lights, entities: g.stats.entities, particles: g.stats.particles } });
})()`;

/** Open the live 3 v 3 at 1080p, render scale pinned to 1 and adaptive resolution frozen; the roster's [name, id]. */
async function setupLive(page: Page): Promise<[string, number][]> {
  await openLive(page, PERF_QUERY);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const g = __echo.game; Object.assign(g.settings, { fogOfWar: true, godMode: true }); g.applySettings(); ${process.env.PERF_ADAPT ? "" : "g.perf.cooldown = 1e9;"} g.renderer.renderScale = 1; })()`);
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
  await run(page, `__echo.ext.perf.settle(${Number(process.env.PERF_SETTLE ?? 3000)})`);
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
    const times = (process.env.PERF_TIMES ?? "golden,night").split(",") as ("golden" | "night")[];
    for (const [i, time] of times.entries()) {
      await stageLive(page, ids, time);
      const r = JSON.parse((await run(page, SAMPLE_LIVE(6000))) as string) as Record<string, unknown>;
      console.log(`[perf-live] ${time}: ${JSON.stringify(r)}`);
      report[`${time}-${i}`] = r;
      await snap(`live-${time}-${i}`);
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
    await printProfile(page, profile as unknown as CpuProfile, live.frames as number);
  },
};

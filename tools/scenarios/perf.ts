/**
 * The perf scenario (PLAN §9 "Performance", §7 M6): a 3 v 3 firefight on
 * Dust Yard with a smoke and an HE, fog of war on, topped up to 16 shadowed
 * lights and ~3,000 particles (`__scrim.ext.perf.stress`), measured at golden
 * hour and at night, at 1280×720 and 1920×1080 with the render scale pinned
 * to 1. For each: the wall time of a frame (rendered and waited for) and the
 * GPU time of every pass (timer queries), plus the calm courtyard before the
 * fight and the CPU cost of a frame of the fight (sim, systems, particles,
 * frame building). `[perf] REPORT {…}` carries everything as JSON (and
 * PERF_REPORT=<file> writes it there). PERF_QUICK=1: the golden fight at
 * 1080p only; PERF_DETAIL=1: every entity draw timed; PERF_NOCULL=1: no
 * entity culling (for a pixel diff against the culled frames).
 *
 * Deterministic (`?manual`, fixed steps, seeded sim and effects), so the same
 * frames can be compared before and after a rendering change:
 * `bun tools/perf-diff.ts <before> <after>` on the saved frames (the HUD is
 * hidden in them).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { PERF_CPU_SCENARIOS } from "./perf-cpu";
import { PERF_LIVE_SCENARIOS } from "./perf-live";
import { PERF_QUALITY_SCENARIOS } from "./perf-quality";
import { FIRE, js, openPerf, stageFight, VIEW } from "./perf-kit";

const RESOLUTIONS = [
  [1280, 720],
  [1920, 1080],
] as const;
const BENCH_FRAMES = 120;
/** PERF_QUICK=1: only the golden-hour fight at 1080p (for quick A/B while optimising). */
const QUICK = !!process.env.PERF_QUICK;
/** PERF_DETAIL=1: time every entity draw too (by shader). */
const DETAIL = !!process.env.PERF_DETAIL;

interface Bench {
  width: number;
  height: number;
  wall: { mean: number; median: number };
  gpu: { total: number; median: number; min: number; passes: Record<string, number>; medians: Record<string, number>; frames: number } | null;
}

async function resize(page: Page, w: number, h: number): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
}

async function bench(page: Page, label: string, snap: (name: string) => Promise<void>, out: Record<string, unknown>): Promise<void> {
  for (const [w, h] of QUICK ? RESOLUTIONS.slice(1) : RESOLUTIONS) {
    await resize(page, w, h);
    await run(page, `(() => { document.getElementById("ui").style.visibility = "hidden"; __scrim.game.render(); })()`);
    await snap(`${label}-${h}p`);
    await run(page, `document.getElementById("ui").style.visibility = ""`);
    const latency = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.perf.latency(30))`)) as string) as { median: number };
    const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(${BENCH_FRAMES}, { detailed: ${DETAIL} }).then(JSON.stringify)`)) as string) as Bench;
    // Medians: other programs sharing the GPU slow some frames down (the mean and min are in the report).
    const passes = b.gpu ? Object.entries(b.gpu.medians).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(" · ") : "no timer queries";
    console.log(
      `[perf] ${label} ${b.width}×${b.height}: GPU ${b.gpu ? `${b.gpu.median.toFixed(2)} ms median (mean ${b.gpu.total.toFixed(2)}, min ${b.gpu.min.toFixed(2)})` : "?"} — ${passes}; ${b.wall.median.toFixed(2)} ms a frame back to back, ${latency.median.toFixed(2)} ms one at a time`,
    );
    if (DETAIL && b.gpu) console.log(`[perf]   detail: ${JSON.stringify((b.gpu as unknown as { details: unknown }).details)}`);
    out[`${label}-${h}p`] = { width: b.width, height: b.height, wall: b.wall, latency, gpu: b.gpu };
  }
}

async function counts(page: Page): Promise<string> {
  return (await run(
    page,
    `(() => { const g = __scrim.game; g.render(); const s = g.stats; return JSON.stringify({ lights: s.lights, entities: s.entities, particles: s.particles, soldiers: g.sim.state.soldiers.filter((x) => x.alive).length, smokes: g.sim.world.sightBlockers().length }); })()`,
  )) as string;
}

/**
 * A/B experiments on the staged golden fight (1080p, stress on), in one GPU
 * session so clocks and load are shared: PERF_LAB is a JSON list of
 * { name, a, b } page-JS snippets that switch to variant A or B; each variant
 * is benched `PERF_ROUNDS` times, alternating, and the medians compared.
 */
async function lab(page: Page): Promise<void> {
  const experiments = JSON.parse(process.env.PERF_LAB ?? "[]") as { name: string; a: string; b: string }[];
  const rounds = Number(process.env.PERF_ROUNDS ?? 4);
  const med = (xs: number[]) => [...xs].sort((p, q) => p - q)[xs.length >> 1] ?? 0;
  // Build every variant first, then let the driver finish optimising them (it does so in the background).
  for (const ex of experiments) {
    await run(page, ex.a);
    await run(page, ex.b);
  }
  await run(page, `__scrim.ext.perf.settle(${Number(process.env.PERF_SETTLE ?? 12_000)})`);
  for (const ex of experiments) {
    type Acc = { total: number[]; wall: number[]; passes: Record<string, number[]> };
    const res: Record<"a" | "b", Acc> = { a: { total: [], wall: [], passes: {} }, b: { total: [], wall: [], passes: {} } };
    for (let r = 0; r < rounds; r++) {
      for (const v of r % 2 ? (["b", "a"] as const) : (["a", "b"] as const)) {
        await run(page, ex[v]);
        const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(80).then(JSON.stringify)`)) as string) as { wall: { median: number }; gpu: { median: number; medians: Record<string, number> } };
        res[v].total.push(b.gpu.median);
        res[v].wall.push(b.wall.median);
        for (const [k, ms] of Object.entries(b.gpu.medians)) (res[v].passes[k] ??= []).push(ms);
      }
    }
    await run(page, ex.a);
    const line = (v: "a" | "b") =>
      `GPU ${med(res[v].total).toFixed(3)} ms, wall ${med(res[v].wall).toFixed(2)} ms [${Object.entries(res[v].passes)
        .filter(([, xs]) => med(xs) > 0.02)
        .map(([k, xs]) => `${k} ${med(xs).toFixed(3)}`)
        .join(" · ")}]`;
    console.log(`[lab] ${ex.name}: A ${line("a")}  |  B ${line("b")}`);
  }
}

export const PERF_SCENARIOS: Scenarios = {
  ...PERF_LIVE_SCENARIOS,
  ...PERF_CPU_SCENARIOS,
  ...PERF_QUALITY_SCENARIOS,
  async "perf-lab"(page) {
    await openPerf(page);
    await run(page, `(() => { Object.assign(__scrim.game.settings, { fogOfWar: true, godMode: true }); __scrim.game.applySettings(); __scrim.timeOfDay(${js(process.env.PERF_TIME ?? "golden")}); })()`);
    await run(page, `__scrim.debugStep(0.3, 64)`);
    await stageFight(page);
    await run(page, `(() => { __scrim.camera(${js(VIEW)}); __scrim.ext.perf.stress({ lights: 16, particles: 3000, x: ${VIEW.x}, y: ${VIEW.y} }); })()`);
    await resize(page, 1920, 1080);
    await lab(page);
  },
  async perf(page, snap) {
    await openPerf(page);
    const info = await run(page, "JSON.stringify(__scrim.ext.perf.info())");
    console.log(`[perf] ${info}`);
    const report: Record<string, unknown> = { info: JSON.parse(info as string) };
    // PERF_NOCULL=1: draw every entity quad (the frames must match the culled ones pixel for pixel).
    if (process.env.PERF_NOCULL) await run(page, "__scrim.game.renderer.cullEntities = false");
    // The driver optimises freshly built programs in the background for several seconds: measure after that.
    await run(page, "__scrim.ext.perf.settle(10000)");
    await run(page, `(() => { Object.assign(__scrim.game.settings, { fogOfWar: true, godMode: true }); __scrim.game.applySettings(); })()`);
    for (const time of QUICK ? (["golden"] as const) : (["golden", "night"] as const)) {
      await run(page, `(() => { __scrim.game.restart(); __scrim.timeOfDay(${js(time)}); __scrim.ext.perf.stress(null); __scrim.camera(null); })()`);
      await run(page, `__scrim.debugStep(0.3, 64)`);
      if (time === "golden" && !QUICK) {
        // The calm courtyard (the lead's first baseline): no fight, no stress.
        await run(page, `(() => { __scrim.teleport(24.5, 13.5); __scrim.setAim(31, 18); __scrim.camera(null); })()`);
        await run(page, `__scrim.debugStep(1.0, 64)`);
        await bench(page, "calm", snap, report);
        await run(page, `(() => { __scrim.game.restart(); __scrim.timeOfDay("golden"); })()`);
        await run(page, `__scrim.debugStep(0.3, 64)`);
      }
      await stageFight(page);
      await run(page, `(() => { __scrim.camera(${js(VIEW)}); __scrim.ext.perf.stress({ lights: 16, particles: 3000, x: ${VIEW.x}, y: ${VIEW.y} }); })()`);
      const c = await counts(page);
      console.log(`[perf] ${time} fight frame: ${c}`);
      report[`${time}-counts`] = JSON.parse(c);
      await bench(page, `fight-${time}`, snap, report);
      await run(page, "__scrim.ext.perf.stress(null)");
    }
    // CPU: a second of the fight, frame by frame at 60 fps (sim, bots, systems, particles; then build + submit).
    await resize(page, 1280, 720);
    await run(page, `(() => { __scrim.camera(null); __scrim.hold({ buttons: ${FIRE} }); })()`);
    const cpu = (await run(page, `JSON.stringify(__scrim.ext.perf.cpu(120, 1 / 60))`)) as string;
    await run(page, "__scrim.hold(null)");
    console.log(`[perf] CPU per frame (ms): ${cpu}`);
    report.cpu = JSON.parse(cpu);
    const json = JSON.stringify(report);
    console.log(`[perf] REPORT ${json}`);
    if (process.env.PERF_REPORT) await Bun.write(process.env.PERF_REPORT, json);
  },
};

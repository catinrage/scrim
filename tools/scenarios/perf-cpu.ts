/**
 * The page's JS per frame (M6 performance pass, "CPU"): the staged 3 v 3 of
 * the perf scenario (six soldiers, a smoke, an HE, the player firing), stepped
 * at 60 fps in ?manual with every frame waited for, so GL calls never block on
 * a busy GPU process and the times are the JS alone. Prints the time per frame
 * (advance: sim + systems + particles; render: frame building + GL submission),
 * a CPU profile (top functions) and an allocation profile (what makes the
 * garbage: bytes per frame by function).
 *
 *   PERF_FRAMES=240 (frames profiled), PERF_TOP=30 (lines), PERF_STRESS=1 (top up to 16 lights, 3,000 particles)
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { FIRE, openPerf, stageFight, VIEW } from "./perf-kit";
import { printAllocations, printProfile, type AllocNode, type CpuProfile } from "./perf-profile";

async function stage(page: Page): Promise<void> {
  await openPerf(page);
  await run(page, `(() => { Object.assign(__scrim.game.settings, { fogOfWar: true, godMode: true }); __scrim.game.applySettings(); __scrim.timeOfDay(${JSON.stringify(process.env.PERF_TIME ?? "golden")}); })()`);
  await run(page, `__scrim.debugStep(0.3, 64)`);
  await stageFight(page);
  if (process.env.PERF_STRESS === "1") await run(page, `__scrim.ext.perf.stress({ lights: 16, particles: 3000, x: ${VIEW.x}, y: ${VIEW.y} })`);
  await run(page, `(() => { __scrim.game.renderer.renderScale = 1; __scrim.game.renderer.resize(true); __scrim.hold({ buttons: ${FIRE} }); })()`);
  // Warm the JIT up on the same work.
  await run(page, `__scrim.ext.perf.cpu(120, 1 / 60)`);
}

export const PERF_CPU_SCENARIOS: Scenarios = {
  async "perf-cpu"(page) {
    await stage(page);
    const frames = Number(process.env.PERF_FRAMES ?? 240);
    const top = Number(process.env.PERF_TOP ?? 30);
    const plain = (await run(page, `JSON.stringify(__scrim.ext.perf.cpu(${frames}, 1 / 60))`)) as string;
    console.log(`[perf-cpu] per frame (ms): ${plain}`);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
    await cdp.send("Profiler.start");
    await run(page, `__scrim.ext.perf.cpu(${frames}, 1 / 60)`);
    const { profile } = await cdp.send("Profiler.stop");
    await printProfile(page, profile as unknown as CpuProfile, frames, top);
    await cdp.send("HeapProfiler.enable");
    await cdp.send("HeapProfiler.startSampling", { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    await run(page, `__scrim.ext.perf.cpu(${frames}, 1 / 60)`);
    const { profile: heap } = await cdp.send("HeapProfiler.stopSampling");
    await printAllocations(page, (heap as unknown as { head: AllocNode }).head, frames, top);
    await run(page, "__scrim.hold(null)");
  },
};

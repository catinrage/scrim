/**
 * Load performance (the boot timeline, client/boot/timeline.ts): how the page's first load went — the time to the
 * first frame, the main thread's long tasks, the slowest steps and shader programs, the JS heap and GPU memory.
 *
 *   SHOT_LIVE=1 bun tools/shot.ts boot [outDir]
 *
 * It reads the report of the page the harness opened (a fresh browser: nothing in the shader caches), waits until
 * every program is built (the background pre-warm too), prints a summary and writes the whole report to
 * <outDir>/boot-report.json. BOOT_STILL=1 then reloads the page and saves one still of the loading screen.
 */
import type { BootReport } from "../../src/client/boot/timeline";
import { run, type Scenarios } from "./common";

const secs = (ms: number | null): string => (ms === null ? "—" : `${(ms / 1000).toFixed(2)} s`);

async function report(page: Parameters<Scenarios[string]>[0]): Promise<BootReport> {
  return JSON.parse((await run(page, "JSON.stringify(__scrim.boot)")) as string) as BootReport;
}

export const BOOT_SCENARIOS: Scenarios = {
  async boot(page, snap) {
    const outDir = process.argv[3] ?? "/tmp/scrim-shots";
    // Every program built, the background ones too (at most two minutes more).
    await page.waitForFunction("__scrim.boot && __scrim.boot.programs.allDoneMs !== null", null, { timeout: 120_000, polling: 100 }).catch(() => console.log("[boot] not every program was built in time"));
    const r = await report(page);
    await Bun.write(`${outDir}/boot-report.json`, JSON.stringify(r, null, 2));
    const p = r.programs;
    console.log(`[boot] GPU: ${r.gl.renderer} (${r.gl.vendor}), parallel compile ${r.gl.parallelCompile ? "on" : "off"}`);
    console.log(`[boot] bundle ran at ${secs(r.bundleMs)}; first frame at ${secs(r.firstFrameMs)}`);
    console.log(`[boot] programs: ${p.total} (${p.firstFrame} for the first frame, ready at ${secs(p.firstFrameDoneMs)}; all at ${secs(p.allDoneMs)})`);
    console.log(`[boot] first draws: ${p.probed} programs drew once as they were built (${secs(p.probeMs)} in all), ${p.failed} failed; built after the first frame: ${p.afterFirstFrame}`);
    console.log(`[boot] long tasks: ${r.longTasks.count}, ${secs(r.longTasks.totalMs)} in all, longest ${secs(r.longTasks.maxMs)}`);
    console.log(`[boot] JS heap: ${r.heap ? `${r.heap.usedMB} MB (peak ${r.heap.peakMB} MB)` : "n/a"}; GPU: ${r.gpu ? `${r.gpu.totalMB} MB (peak ${r.gpu.peakMB} MB: textures ${r.gpu.texturesMB}, depth ${r.gpu.renderbuffersMB}, buffers ${r.gpu.buffersMB})` : "n/a"}`);
    console.log(`[boot] steps: ${[...r.steps].sort((a, b) => b.ms - a.ms).map((s) => `${s.name} ${secs(s.ms)}`).join(", ")}`);
    console.log(`[boot] slowest programs: ${p.slowest.map((q) => `${q.label} ${secs(q.ms)}${q.firstFrame ? "" : " (bg)"}`).join(", ")}`);
    if (process.env.BOOT_STILL) {
      // The loading screen, a moment into a reload (the shader caches are warm now: this is only for its look).
      await page.reload({ waitUntil: "commit" });
      await page.waitForTimeout(Number(process.env.BOOT_STILL_MS ?? 700));
      await snap("loading");
    }
  },
};

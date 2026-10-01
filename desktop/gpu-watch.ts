/**
 * Watch how Chromium uses the GPU once the app runs (desktop/main.ts), and act on trouble (desktop/gpu-config.ts has
 * the decisions): Chromium falls back to compositing in software without a word — the game then shows a fraction of
 * its frames, the GPU idle. The trouble is logged; on the backend the app chose by itself (Vulkan) it is also written
 * to the profile, and the app starts again on Chromium's own backend while it is still loading.
 */
import { app } from "electron";
import { writeFileSync } from "node:fs";
import { fallbackText, gpuTrouble, onTrouble, type GpuFeatures, type GpuPlan } from "./gpu-config";
import type { Log } from "./log";

/** When the status is asked again after the watch starts (ms): Chromium says when it changes, and is asked besides. */
const CHECK_AT_MS: readonly number[] = [1000, 3000, 6000, 12_000];

export interface GpuWatchOptions {
  readonly plan: GpuPlan;
  /** Where the trouble is written down (GPU_FALLBACK_FILE in the profile). */
  readonly fallbackFile: string;
  readonly build: string;
  /** A test run reports what it sees: nothing is written, nothing restarts. */
  readonly testRun: boolean;
  /** When the app started (epoch ms). */
  readonly startedAt: number;
  readonly log: Log;
}

export function watchGpu(o: GpuWatchOptions): void {
  let logged = "";
  let done = false;
  const check = (): void => {
    if (done) return;
    const trouble = gpuTrouble(app.getGPUFeatureStatus() as GpuFeatures);
    if (trouble === null) return;
    if (trouble !== logged) o.log(`GPU trouble: ${trouble}`);
    logged = trouble;
    const act = onTrouble(o.plan, trouble, Date.now() - o.startedAt, o.testRun);
    if (act === "nothing") return;
    done = true;
    try {
      writeFileSync(o.fallbackFile, fallbackText({ build: o.build, trouble }));
    } catch (err) {
      // Not written: the next start would choose Vulkan again, so there is no starting again either.
      o.log(`${o.fallbackFile} not written: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (act === "remember") {
      o.log("the next start uses Chromium's own backend");
      return;
    }
    o.log("starting again on Chromium's own backend");
    app.relaunch();
    app.exit(0);
  };
  app.on("gpu-info-update", check);
  for (const ms of CHECK_AT_MS) setTimeout(check, ms);
}

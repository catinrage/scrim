/**
 * The frame stats card's GPU lines: per-pass GPU times from the perf track's
 * timer queries (render/gpu-timer.ts), read through its debug helpers
 * (`__scrim.ext.perf`, the debug-helper registry) so the ui needs no handle
 * on the renderer. The timer runs only while the card shows (it costs
 * nothing when off). Each reading is the mean of every frame timed since the
 * previous one; results arrive a frame or more late, as timer queries do.
 */
import { DEBUG_EXT } from "../client/debug-ext";

/** Seconds between readings (a readout that changes every frame cannot be read). */
export const GPU_READ_EVERY = 0.5;

export interface GpuReading {
  /** Mean GPU milliseconds per frame, all passes. */
  total: number;
  /** Frames averaged. */
  frames: number;
  /** [pass, ms], slowest first. */
  passes: readonly (readonly [string, number])[];
}

/** What the card shows: a reading, "waiting" (on, nothing back yet), "none" (no timer queries) or null (no perf helpers). */
export type GpuState = GpuReading | "waiting" | "none" | null;

interface PerfHelpers {
  gpu(on: boolean): { supported: boolean; enabled: boolean };
  timings(): { frames: number; total: number; passes: Record<string, number> };
  reset(): void;
}

/** The perf track's helpers, if they are registered and still have the shape this reads. */
function perfHelpers(): PerfHelpers | null {
  const p = DEBUG_EXT.perf as Partial<Record<keyof PerfHelpers, unknown>> | undefined;
  if (!p || typeof p.gpu !== "function" || typeof p.timings !== "function" || typeof p.reset !== "function") return null;
  return p as unknown as PerfHelpers;
}

/** Short names for the renderer's passes (render/gpu-timer.ts GPU_PASSES), to fit three to a line. */
const SHORT: Readonly<Record<string, string>> = { occlusion: "occl", entities: "ents", afterimage: "after", composite: "comp", decals: "decal", overhead: "over" };

/** "scene 1.20" pairs for the slowest `most` passes, `perLine` to a line. */
export function gpuLines(r: GpuReading, perLine = 3, most = 6): string[] {
  const cells = r.passes.slice(0, most).map(([pass, ms]) => `${(SHORT[pass] ?? pass.slice(0, 5)).padEnd(5)} ${ms.toFixed(2)}`);
  const lines: string[] = [];
  for (let i = 0; i < cells.length; i += perLine) lines.push(`  ${cells.slice(i, i + perLine).join("  ")}`);
  return lines;
}

export class GpuReadout {
  state: GpuState = null;
  private on = false;
  private since = 0;

  /** Once per game update: switch the timer with the card and take a reading every GPU_READ_EVERY s. */
  update(dt: number, cardShown: boolean): void {
    const perf = perfHelpers();
    if (!perf) {
      this.state = null;
      return;
    }
    if (cardShown !== this.on) {
      this.on = cardShown;
      const r = perf.gpu(cardShown);
      perf.reset();
      this.since = 0;
      this.state = cardShown ? (r.supported ? "waiting" : "none") : null;
    }
    if (!this.on || this.state === "none") return;
    this.since += dt;
    if (this.since < GPU_READ_EVERY && this.state !== "waiting") return;
    const t = perf.timings();
    if (t.frames === 0) return;
    const passes = Object.entries(t.passes).sort((a, b) => b[1] - a[1]);
    this.state = { total: t.total, frames: t.frames, passes };
    perf.reset();
    this.since = 0;
  }

  /** Stop the timer if the card had it running. */
  dispose(): void {
    if (this.on) perfHelpers()?.gpu(false);
    this.on = false;
    this.state = null;
  }
}

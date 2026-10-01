/**
 * The boot timeline (load performance): what the page does from the bundle's start to the first frame and just after
 * it — each step's time (performance.mark / measure, so DevTools' Performance panel shows them too), each shader
 * program's build (handed to the driver → complete → ready), the main thread's long tasks, the JS heap and the GPU
 * bytes the renderer allocated. Read as `__scrim.boot`; the `?boot=1` overlay shows it (ui/boot-overlay.ts), so a
 * screenshot of the overlay carries the real numbers of the browser and GPU it ran on (the renderer string says which).
 *
 * Pure apart from the clock and the marks, both injected (tests pass their own).
 */

/** The parts of `performance` the timeline uses. */
export interface BootClock {
  now(): number;
  mark?(name: string): unknown;
  measure?(name: string, start: string, end: string): unknown;
}

/** One shader program's build, as the renderer's program builds record it (render/program-builds.ts). */
export interface ProgramTiming {
  readonly label: string;
  /** When its compile and link were handed to the driver (performance.now() ms), −1 while it waits its turn. */
  readonly submittedAt: number;
  /** JS time spent handing it over (shaderSource, compileShader, linkProgram). */
  readonly submitMs: number;
  /** When the driver first said it was done (COMPLETION_STATUS_KHR), −1 until then. */
  readonly completedAt: number;
  /** When it was checked and set up and could draw, −1 until then; and how long that took (a blocking link without KHR_parallel_shader_compile). */
  readonly readyAt: number;
  readonly finalizeMs: number;
  /** What its first draw took (render/program-probe.ts: where a driver compiles it for good), 0 or absent without one. */
  readonly probeMs?: number;
  /** When it failed to build or to draw and was given up (render/program-builds.ts), −1 or absent when it did not. */
  readonly failedAt?: number;
  /** Wanted by the first frame (true), or pre-warmed in the background after it. */
  readonly firstFrame: boolean;
}

/** Bytes of GPU memory the renderer allocated (render/gpu-memory.ts). */
export interface GpuBytes {
  readonly textures: number;
  readonly renderbuffers: number;
  readonly buffers: number;
  readonly total: number;
  readonly peak: number;
}

export interface BootStepReport {
  readonly name: string;
  /** Since navigation start (ms). */
  readonly startMs: number;
  /** −1 while it runs. */
  readonly ms: number;
}

export interface ProgramReport {
  readonly label: string;
  /** From being handed to the driver to the driver saying it is done (ms): its compile and link, as the page waited for it. */
  readonly ms: number;
  readonly submitMs: number;
  readonly finalizeMs: number;
  readonly firstFrame: boolean;
}

export interface BootReport {
  /** The GPU and driver the page runs on (WEBGL_debug_renderer_info's unmasked strings). */
  readonly gl: { readonly renderer: string; readonly vendor: string; readonly parallelCompile: boolean };
  /** When the first whole frame was drawn (ms since navigation start), null until then. */
  readonly firstFrameMs: number | null;
  /** When the bundle started to run (ms since navigation start). */
  readonly bundleMs: number;
  readonly steps: readonly BootStepReport[];
  readonly programs: {
    readonly total: number;
    readonly ready: number;
    /** Failed to build or to draw, and given up (render/program-builds.ts): `failures` names them. */
    readonly failed: number;
    /** Built before the first frame, and when the last of them was ready (ms since navigation start). */
    readonly firstFrame: number;
    readonly firstFrameDoneMs: number | null;
    /** Every program done with — ready, or failed and given up (the background pre-warm included) —, ms since navigation start. */
    readonly allDoneMs: number | null;
    /** The slowest first (their build as the page waited for it). */
    readonly slowest: readonly ProgramReport[];
    /** Being built right now, and for how long so far (ms). */
    readonly compiling: readonly { readonly label: string; readonly ms: number }[];
  };
  readonly longTasks: { readonly count: number; readonly totalMs: number; readonly maxMs: number };
  /** The JS heap now and at its peak (MB; Chrome's performance.memory), null where the browser does not say. */
  readonly heap: { readonly usedMB: number; readonly peakMB: number } | null;
  readonly gpu: { readonly texturesMB: number; readonly renderbuffersMB: number; readonly buffersMB: number; readonly totalMB: number; readonly peakMB: number } | null;
}

/** What the report reads besides the timeline itself. */
export interface BootSources {
  readonly gl?: { renderer: string; vendor: string; parallelCompile: boolean };
  readonly programs?: readonly ProgramTiming[];
  readonly gpu?: GpuBytes | null;
  /** The JS heap in use now (bytes), when the browser says. */
  readonly heapBytes?: number | null;
  /** The programs being built right now, and since when (performance.now() ms). */
  readonly compiling?: readonly { label: string; since: number }[];
}

interface Step {
  name: string;
  start: number;
  end: number;
}

const MB = 1024 * 1024;
const round = (v: number): number => Math.round(v * 10) / 10;
/** Programs listed in a report, slowest first. */
export const REPORT_PROGRAMS = 12;

export class BootTimeline {
  private readonly steps: Step[] = [];
  private readonly open = new Map<string, Step>();
  private longCount = 0;
  private longTotal = 0;
  private longMax = 0;
  private heapPeak = 0;
  private heapSeen = false;
  private firstFrame = -1;
  readonly bundleAt: number;

  constructor(private readonly clock: BootClock) {
    this.bundleAt = clock.now();
    clock.mark?.("boot:bundle");
  }

  /** A step starts (steps may overlap: the shader builds run while the CPU steps do). */
  begin(name: string): void {
    if (this.open.has(name)) return;
    const step = { name, start: this.clock.now(), end: -1 };
    this.open.set(name, step);
    this.steps.push(step);
    this.clock.mark?.(`boot:${name}:start`);
  }

  /** A step ends (nothing when it was never begun or already ended). */
  end(name: string): void {
    const step = this.open.get(name);
    if (!step) return;
    this.open.delete(name);
    step.end = this.clock.now();
    this.clock.mark?.(`boot:${name}:end`);
    try {
      this.clock.measure?.(`boot:${name}`, `boot:${name}:start`, `boot:${name}:end`);
    } catch {
      // A measure between marks the browser has dropped (a cleared timeline): the step's own times still count.
    }
  }

  /** Time a synchronous step. */
  run<T>(name: string, fn: () => T): T {
    this.begin(name);
    try {
      return fn();
    } finally {
      this.end(name);
    }
  }

  /** A long task on the main thread (PerformanceObserver "longtask"). */
  longTask(duration: number): void {
    this.longCount++;
    this.longTotal += duration;
    this.longMax = Math.max(this.longMax, duration);
  }

  /** Note the JS heap in use (bytes), for its peak. */
  sampleHeap(bytes: number | null | undefined): void {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return;
    this.heapSeen = true;
    this.heapPeak = Math.max(this.heapPeak, bytes);
  }

  /** The first whole frame is drawn (once). */
  markFirstFrame(): void {
    if (this.firstFrame >= 0) return;
    this.firstFrame = this.clock.now();
    this.clock.mark?.("boot:first-frame");
  }

  get firstFrameAt(): number | null {
    return this.firstFrame >= 0 ? this.firstFrame : null;
  }

  report(src: BootSources = {}): BootReport {
    this.sampleHeap(src.heapBytes);
    const programs = src.programs ?? [];
    const ready = programs.filter((p) => p.readyAt >= 0);
    const first = programs.filter((p) => p.firstFrame);
    // When a program was done with: ready, or failed and given up (nothing waits for a failed program).
    const doneAt = (p: ProgramTiming): number => (p.readyAt >= 0 ? p.readyAt : (p.failedAt ?? -1));
    const lastReady = (list: readonly ProgramTiming[]): number | null =>
      list.length > 0 && list.every((p) => doneAt(p) >= 0) ? round(Math.max(...list.map(doneAt))) : null;
    const slowest = programs
      .filter((p) => p.submittedAt >= 0 && (p.completedAt >= 0 || p.readyAt >= 0))
      .map((p) => ({ label: p.label, ms: round((p.completedAt >= 0 ? p.completedAt : p.readyAt) - p.submittedAt), submitMs: round(p.submitMs), finalizeMs: round(p.finalizeMs), firstFrame: p.firstFrame }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, REPORT_PROGRAMS);
    const gpu = src.gpu;
    return {
      gl: src.gl ?? { renderer: "", vendor: "", parallelCompile: false },
      firstFrameMs: this.firstFrame >= 0 ? round(this.firstFrame) : null,
      bundleMs: round(this.bundleAt),
      steps: this.steps.map((s) => ({ name: s.name, startMs: round(s.start), ms: s.end >= 0 ? round(s.end - s.start) : -1 })),
      programs: {
        total: programs.length,
        ready: ready.length,
        failed: programs.filter((p) => p.readyAt < 0 && (p.failedAt ?? -1) >= 0).length,
        firstFrame: first.length,
        firstFrameDoneMs: lastReady(first),
        allDoneMs: lastReady(programs),
        slowest,
        compiling: (src.compiling ?? []).map((c) => ({ label: c.label, ms: round(this.clock.now() - c.since) })),
      },
      longTasks: { count: this.longCount, totalMs: round(this.longTotal), maxMs: round(this.longMax) },
      heap: this.heapSeen ? { usedMB: round((src.heapBytes ?? this.heapPeak) / MB), peakMB: round(this.heapPeak / MB) } : null,
      gpu: gpu
        ? {
            texturesMB: round(gpu.textures / MB),
            renderbuffersMB: round(gpu.renderbuffers / MB),
            buffersMB: round(gpu.buffers / MB),
            totalMB: round(gpu.total / MB),
            peakMB: round(gpu.peak / MB),
          }
        : null,
    };
  }
}

/**
 * Per-pass GPU timings (M6 performance pass) with EXT_disjoint_timer_query_webgl2.
 *
 * Off by default and free when off: every call returns at once unless a frame
 * is being timed. When on, each pass of a frame gets one TIME_ELAPSED query
 * (queries cannot nest, so passes are timed one after another); results come
 * back a frame or more later (WebGL never reports a result before the task
 * that issued it has returned to the event loop), so `poll()` collects every
 * finished frame. A disjoint event (the GPU was reset or throttled) throws the
 * pending frames away.
 *
 * Read with `summary()` (the mean of every frame since `reset()`, per pass and
 * in total) or `latest` (a smoothed per-pass figure for the live debug card).
 */
import type { GL } from "./gl";

/**
 * The renderer's passes, in the order they run (render/renderer.ts) — but the portals' (appended, the portal gun):
 * `portals` (the windows' own views) runs after `decals`, `windows` (laid on the floor) after `scene`; and the grass's
 * (appended, grass that grows): its light before the world pass, its blades after `scene` (or `windows`).
 */
export const GPU_PASSES = ["occlusion", "decals", "scene", "entities", "lit", "glow", "overhead", "weather", "afterimage", "shock", "bloom", "composite", "portals", "windows", "grass", "customPost"] as const;
export type GpuPass = (typeof GPU_PASSES)[number];

/** Frames of queries kept in flight at most (older ones are dropped rather than let the pool grow). */
const MAX_PENDING = 8;
/** Smoothing of `latest` (fraction of each new frame). */
const EMA = 0.1;

interface TimerExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

interface FrameQueries {
  /** Index into GPU_PASSES of each query. */
  passes: number[];
  /** Finer label of each query ("" for none): `detailed` mode, e.g. one per entity shader. */
  details: string[];
  queries: WebGLQuery[];
}

export interface GpuSummary {
  /** Frames averaged. */
  frames: number;
  /** Mean milliseconds per pass (passes that never ran are absent). */
  passes: Partial<Record<GpuPass, number>>;
  /** Mean milliseconds per frame, all passes. */
  total: number;
  /** Median and fastest frame (ms, all passes): steadier than the mean on a GPU that changes clocks. */
  median: number;
  min: number;
  /** Median milliseconds per pass (over the frames it ran in): robust to frames slowed by other work on the GPU. */
  medians: Partial<Record<GpuPass, number>>;
  /** `detailed` mode: mean milliseconds per finer label (inside its pass). */
  details: Record<string, number>;
}

/** Frame totals kept for the median (the oldest are forgotten). */
const MAX_TOTALS = 1024;

export class GpuTimer {
  /** Whether the extension exists (timings stay empty without it). */
  readonly supported: boolean;
  /** Smoothed milliseconds per pass, for a live display. */
  readonly latest: Partial<Record<GpuPass, number>> = {};
  latestTotal = 0;
  private readonly ext: TimerExt | null;
  private on = false;
  private current: FrameQueries | null = null;
  private open = false;
  private readonly pending: FrameQueries[] = [];
  private readonly pool: WebGLQuery[] = [];
  private readonly sums = new Float64Array(GPU_PASSES.length);
  private readonly ran = new Uint8Array(GPU_PASSES.length);
  private readonly frameMs = new Float64Array(GPU_PASSES.length);
  private sumTotal = 0;
  private frames = 0;
  private readonly totals: number[] = [];
  /** Per pass, its time in each recorded frame (up to MAX_TOTALS), for the medians. */
  private readonly samples: number[][] = GPU_PASSES.map(() => []);
  private readonly detailSums = new Map<string, number>();
  /** Frames thrown away (disjoint, or too many in flight). */
  dropped = 0;
  /** Debug: time finer pieces too (the renderer gives each entity shader its own query). */
  detailed = false;

  constructor(private readonly gl: GL) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null;
    this.supported = this.ext !== null;
  }

  get enabled(): boolean {
    return this.on;
  }

  /** Start or stop timing; stopping frees every query. */
  set enabled(on: boolean) {
    const want = on && this.supported;
    if (want === this.on) return;
    this.on = want;
    if (!want) {
      this.endPass();
      this.current = null;
      for (const f of this.pending.splice(0)) this.recycle(f);
      for (const q of this.pool.splice(0)) this.gl.deleteQuery(q);
    }
  }

  /** Forget the accumulated means (not the smoothed `latest`). */
  reset(): void {
    this.sums.fill(0);
    this.ran.fill(0);
    this.sumTotal = 0;
    this.frames = 0;
    this.totals.length = 0;
    for (const s of this.samples) s.length = 0;
    this.detailSums.clear();
    this.dropped = 0;
  }

  /** Called by the renderer before its first pass. */
  beginFrame(): void {
    if (!this.on) return;
    this.poll();
    this.current = { passes: [], details: [], queries: [] };
  }

  /** Time the GPU work issued from here until the next begin() or endFrame(); `detail` labels it finer. */
  begin(pass: GpuPass, detail = ""): void {
    const f = this.current;
    if (!f) return;
    this.endPass();
    const q = this.pool.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext!.TIME_ELAPSED_EXT, q);
    this.open = true;
    f.passes.push(GPU_PASSES.indexOf(pass));
    f.details.push(detail);
    f.queries.push(q);
  }

  /** Called by the renderer after its last pass. */
  endFrame(): void {
    const f = this.current;
    if (!f) return;
    this.endPass();
    this.current = null;
    this.pending.push(f);
    while (this.pending.length > MAX_PENDING) {
      this.recycle(this.pending.shift()!);
      this.dropped++;
    }
  }

  /** Collect every frame whose results are in (oldest first). */
  poll(): void {
    if (!this.on || this.pending.length === 0) return;
    const gl = this.gl;
    if (gl.getParameter(this.ext!.GPU_DISJOINT_EXT)) {
      this.dropped += this.pending.length;
      for (const f of this.pending.splice(0)) this.recycle(f);
      return;
    }
    while (this.pending.length > 0) {
      const f = this.pending[0]!;
      const last = f.queries[f.queries.length - 1];
      if (last && !gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE)) return;
      this.pending.shift();
      this.record(f);
      this.recycle(f);
    }
  }

  /** Mean per pass and per frame since the last reset(). */
  summary(): GpuSummary {
    const passes: Partial<Record<GpuPass, number>> = {};
    const n = Math.max(1, this.frames);
    GPU_PASSES.forEach((pass, i) => {
      if (this.ran[i]) passes[pass] = this.sums[i]! / n;
    });
    const sorted = [...this.totals].sort((a, b) => a - b);
    const medians: Partial<Record<GpuPass, number>> = {};
    GPU_PASSES.forEach((pass, i) => {
      const s = [...this.samples[i]!].sort((a, b) => a - b);
      if (s.length > 0) medians[pass] = s[s.length >> 1]!;
    });
    const details: Record<string, number> = {};
    for (const [label, ms] of this.detailSums) details[label] = ms / n;
    return { frames: this.frames, passes, total: this.sumTotal / n, median: sorted[sorted.length >> 1] ?? 0, min: sorted[0] ?? 0, medians, details };
  }

  private endPass(): void {
    if (!this.open) return;
    this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
    this.open = false;
  }

  private record(f: FrameQueries): void {
    const gl = this.gl;
    const ms = this.frameMs;
    ms.fill(-1);
    let total = 0;
    for (let i = 0; i < f.queries.length; i++) {
      const t = (gl.getQueryParameter(f.queries[i]!, gl.QUERY_RESULT) as number) / 1e6;
      const k = f.passes[i]!;
      ms[k] = Math.max(0, ms[k]!) + t;
      total += t;
      const label = f.details[i]!;
      if (label) this.detailSums.set(label, (this.detailSums.get(label) ?? 0) + t);
    }
    for (let k = 0; k < GPU_PASSES.length; k++) {
      const pass = GPU_PASSES[k]!;
      const t = ms[k]!;
      const prev = this.latest[pass];
      if (t >= 0) {
        this.sums[k] = this.sums[k]! + t;
        this.ran[k] = 1;
        const s = this.samples[k]!;
        if (s.length < MAX_TOTALS) s.push(t);
        this.latest[pass] = prev === undefined ? t : prev + (t - prev) * EMA;
      } else if (prev !== undefined) {
        this.latest[pass] = prev * (1 - EMA);
      }
    }
    this.sumTotal += total;
    if (this.totals.length < MAX_TOTALS) this.totals.push(total);
    this.latestTotal += (total - this.latestTotal) * (this.frames === 0 ? 1 : EMA);
    this.frames++;
  }

  private recycle(f: FrameQueries): void {
    for (const q of f.queries) this.pool.push(q);
    f.queries.length = 0;
    f.passes.length = 0;
    f.details.length = 0;
  }
}

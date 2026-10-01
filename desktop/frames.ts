/**
 * How fast the app presents: the statistics of a run of frame times, the scripts that take them in the game's page
 * (desktop/frame-report.ts runs them in a test run of the app), and the rule desktop/boot-check.ts fails a run by.
 *
 * A frame's time is what requestAnimationFrame hands its callback: when Chromium's compositor began the frame. The
 * page is given a frame only as the last one is taken off its hands, so the rate of these is the rate the window is
 * presented at, and their spacing is the refresh Chromium believes in (16.7 ms: a 60 Hz clock of its own; the
 * display's 6.1 ms on a 165 Hz screen when it follows the display).
 */

export interface FrameStats {
  /** Intervals measured (one fewer than the frames seen). */
  readonly frames: number;
  /** Frames per second: 1000 / the mean interval. */
  readonly fps: number;
  readonly meanMs: number;
  readonly p50Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
}

const round = (v: number, digits = 2): number => Math.round(v * 10 ** digits) / 10 ** digits;

/** The value at share `p` (0..1) of a sorted list (nearest rank). */
function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))]!;
}

/** The statistics of the intervals between frame times (ms, ascending); null for fewer than two frames. */
export function frameStats(stamps: readonly number[]): FrameStats | null {
  if (stamps.length < 2) return null;
  const gaps: number[] = [];
  for (let i = 1; i < stamps.length; i++) gaps.push(stamps[i]! - stamps[i - 1]!);
  const sorted = [...gaps].sort((a, b) => a - b);
  const mean = (stamps[stamps.length - 1]! - stamps[0]!) / gaps.length;
  return {
    frames: gaps.length,
    fps: mean > 0 ? round(1000 / mean, 1) : 0,
    meanMs: round(mean),
    p50Ms: round(percentile(sorted, 0.5)),
    p99Ms: round(percentile(sorted, 0.99)),
    maxMs: round(sorted[sorted.length - 1]!),
  };
}

/**
 * Frames per second in each `bucketMs` of a run of frame times, in order (a last bucket cut short is left out): a
 * rate that climbs says the GPU was still waking up, one that dips says where the frames stalled.
 */
export function fpsSeries(stamps: readonly number[], bucketMs = 500): number[] {
  if (stamps.length < 2) return [];
  const start = stamps[0]!;
  const buckets = Math.floor((stamps[stamps.length - 1]! - start) / bucketMs);
  const counts = new Array<number>(buckets).fill(0);
  for (let i = 1; i < stamps.length; i++) {
    const b = Math.floor((stamps[i]! - start - 1e-6) / bucketMs);
    if (b >= 0 && b < buckets) counts[b] = counts[b]! + 1;
  }
  return counts.map((n) => round((n * 1000) / bucketMs, 0));
}

/** In the page: the time of every frame for `ms` milliseconds (a promise of the list). */
export const framesScript = (ms: number): string =>
  `new Promise((resolve) => { const stamps = []; const end = performance.now() + ${Math.round(ms)}; ` +
  "const step = (t) => { stamps.push(t); if (performance.now() < end) requestAnimationFrame(step); else resolve(stamps); }; requestAnimationFrame(step); })";

/** In the page: start the game's GPU timer queries (`__scrim.ext.perf`, src/client/perf-debug.ts); false without them. */
export const GPU_TIMER_START = "(() => { const p = window.__scrim && window.__scrim.ext.perf; if (!p) return false; const r = p.gpu(true); p.reset(); return r.supported; })()";

/** In the page: the GPU time per frame since GPU_TIMER_START, the size drawn at and the game's own frame figures; the timer off again. */
export const GPU_TIMER_READ =
  "(() => { const s = window.__scrim; const p = s.ext.perf; const t = p.timings(); p.gpu(false); const i = p.info(); " +
  "return { frames: t.frames, totalMs: t.total, medianMs: t.median, passes: t.passes, width: i.width, height: i.height, renderScale: i.renderScale, ticks: s.game.stats.ticks, dpr: devicePixelRatio }; })()";

/** The menus of the game a run is measured under (src/ui/layers.ts), and the key that opens and closes each. */
export const OVERLAY_KEYS = { panel: "F1", pause: "Escape" } as const;
export type Overlay = keyof typeof OVERLAY_KEYS;

/** In the page: which menu is up — "none", "panel" (the sandbox panel), "pause", "settings", or "other". */
export const LAYER_SCRIPT =
  '(() => { const up = (name) => { const e = document.querySelector(`[data-ui="${name}"]`); return !!e && !e.hidden; }; const ui = document.getElementById("ui"); ' +
  'return ui && ui.classList.contains("has-panel") ? "panel" : up("pause") ? "pause" : up("settings") ? "settings" : document.body.classList.contains("ui-cursor") ? "other" : "none"; })()';

/** In the page: a key pressed and let go, as the game's input hears it (src/core/input.ts listens on the window). */
export const keyScript = (code: string): string =>
  `(() => { for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code)}, bubbles: true, cancelable: true })); })()`;

/** Presenting under this share of the display's refresh is a problem — when the GPU is not what holds the frames back. */
export const PRESENT_SHARE = 0.6;
/** The GPU is not what holds the frames back when its work on a frame takes under this share of the time between frames. */
export const GPU_SHARE = 0.5;

export interface Presented {
  /** Frames per second the page was given. */
  readonly fps: number;
  /** The refresh rate of the display the window is on (Hz). */
  readonly refreshHz: number;
  /** GPU time per frame (ms), or null when the GPU does not say (no timer queries). */
  readonly gpuMs: number | null;
}

/**
 * What is wrong with how the app presents, or null: it presents at under PRESENT_SHARE of the display's refresh while
 * the GPU spends under GPU_SHARE of each frame's time on it — the frames wait for something other than the GPU (how
 * Chromium presents them). A GPU that is the limit is not a problem of the app's, and one that does not time its work
 * cannot be judged.
 */
export function presentProblem(m: Presented): string | null {
  if (!(m.refreshHz > 0) || !(m.fps > 0) || m.gpuMs === null) return null;
  if (m.fps >= m.refreshHz * PRESENT_SHARE) return null;
  const frameMs = 1000 / m.fps;
  if (m.gpuMs >= frameMs * GPU_SHARE) return null;
  return `presents at ${m.fps.toFixed(0)} fps on a ${m.refreshHz.toFixed(0)} Hz display, with ${m.gpuMs.toFixed(1)} ms of GPU work in each ${frameMs.toFixed(1)} ms frame: the frames wait for something other than the GPU`;
}

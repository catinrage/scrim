/**
 * `__scrim.ext.perf` (M6 performance pass): per-pass GPU timings, benchmarks
 * of the current frame and of the client's CPU work, and the stress top-up.
 *
 *   gpu(on, detailed)  start / stop the per-pass GPU timer queries (render/gpu-timer.ts); detailed:
 *                      each entity draw timed too (by shader), in bench() and timings()
 *   timings()          mean ms per pass since reset() (+ the smoothed live figures)
 *   reset()            forget the accumulated means
 *   settle(ms)         render back to back for a while: some drivers (d3d12 here) optimise a new
 *                      program in the background for seconds, and the GPU clocks up
 *   bench(frames, o)   warm the GPU up, then render the current frame `frames` times (a few back
 *                      to back, then wait) and report wall ms per frame and the GPU passes
 *                      (async: timer results only arrive once the page's task has returned to
 *                      the event loop)
 *   latency(frames)    one frame at a time, each waited for (readPixels): wall ms
 *   throughput(frames) render `frames` frames back to back and wait once: ms per frame when the
 *                      GPU is kept busy (as in live play), stalls on busy buffers included
 *   cpu(frames, dt)    advance the game `frames` times by dt and time the JS: sim + systems +
 *                      particles (advance) and building + submitting the frame (render)
 *   sceneVariant(p)    draw the scene with a patched copy of its shader (A/B experiments), null: the real one
 *   stress(cfg|null)   top every frame up to `lights` extra shadowed lights and `particles`
 *                      particles in all (client/systems/perf-stress.ts)
 *   info()             drawing-buffer size, render scale, the GPU's name
 */
import { SCENE_FS } from "../render/glsl/scene";
import type { Renderer } from "../render/renderer";
import { registerDebug } from "./debug-ext";
import type { Game } from "./game";
import { STRESS, type StressConfig } from "./systems/perf-stress";

/** Frames rendered back to back between waits while benchmarking (≤ the timer's frames in flight). */
const BATCH = 4;

export interface BenchOptions {
  /** Milliseconds of rendering first, not counted (default 800): the GPU clocks up. */
  warmMs?: number;
  /** Time the passes with GPU queries (default true); off measures the wall time alone. */
  gpu?: boolean;
  /** Time every entity draw too, by shader (default false). */
  detailed?: boolean;
}

interface Spread {
  mean: number;
  median: number;
  min: number;
  max: number;
}

function spread(xs: number[]): Spread {
  if (xs.length === 0) return { mean: 0, median: 0, min: 0, max: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { mean: r(xs.reduce((a, b) => a + b, 0) / xs.length), median: r(s[s.length >> 1]!), min: r(s[0]!), max: r(s[s.length - 1]!) };
}

const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const round = (v: number): number => Math.round(v * 1000) / 1000;

/** `current`: how to find the game that runs now (the page's session goes from one match to the next; the helpers are the page's). */
export function registerPerfDebug(current: () => Game, renderer: Renderer): void {
  const gl = renderer.gl;
  const pixel = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const timer = renderer.timer;

  const timings = () => {
    timer.poll();
    const s = timer.summary();
    const passes: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.passes)) passes[k] = round(v);
    const medians: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.medians)) medians[k] = round(v);
    const details: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.details)) details[k] = round(v);
    return { frames: s.frames, total: round(s.total), median: round(s.median), min: round(s.min), passes, medians, details, dropped: timer.dropped };
  };

  registerDebug("perf", {
    gpu: (on: boolean = true, detailed: boolean = false) => {
      timer.enabled = on;
      timer.detailed = detailed;
      return { supported: timer.supported, enabled: timer.enabled, detailed };
    },
    reset: () => timer.reset(),
    /** Render back to back for `ms` (drivers finish optimising new programs in the background; the GPU clocks up). */
    settle: async (ms: number = 10_000) => {
      const until = performance.now() + ms;
      while (performance.now() < until) {
        for (let i = 0; i < 4; i++) current().render();
        sync();
        await nextTask();
      }
    },
    timings,
    bench: async (frames: number = 120, o: BenchOptions = {}) => {
      // Keep the GPU busy first: a laptop GPU idles at low clocks between single frames.
      const was = timer.enabled;
      timer.enabled = false;
      const warmUntil = performance.now() + (o.warmMs ?? 800);
      while (performance.now() < warmUntil) {
        for (let i = 0; i < 4; i++) current().render();
        sync();
        await nextTask();
      }
      timer.enabled = o.gpu !== false;
      const wasDetailed = timer.detailed;
      timer.detailed = o.detailed === true;
      timer.reset();
      const wall: number[] = [];
      let done = 0;
      while (done < frames) {
        const t0 = performance.now();
        for (let i = 0; i < BATCH; i++) current().render();
        sync();
        wall.push((performance.now() - t0) / BATCH);
        done += BATCH;
        await nextTask();
        timer.poll();
      }
      for (let k = 0; k < 30 && timer.enabled && timer.summary().frames < frames; k++) {
        await nextTask();
        timer.poll();
      }
      const gpu = timer.enabled ? timings() : null;
      timer.enabled = was;
      timer.detailed = wasDetailed;
      return { width: renderer.width, height: renderer.height, frames, wall: spread(wall), gpu };
    },
    /** One frame at a time, each waited for: the latency of a frame, round trip to the GPU included. */
    latency: (frames: number = 30) => {
      const wall: number[] = [];
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        current().render();
        sync();
        wall.push(performance.now() - t0);
      }
      return spread(wall);
    },
    throughput: (frames: number = 60) => {
      for (let i = 0; i < 4; i++) current().render();
      sync();
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) current().render();
      sync();
      return round((performance.now() - t0) / frames);
    },
    cpu: (frames: number = 120, dt: number = 1 / 60) => {
      const advance: number[] = [];
      const render: number[] = [];
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        current().advance(dt, false);
        const t1 = performance.now();
        current().render();
        const t2 = performance.now();
        sync();
        advance.push(t1 - t0);
        render.push(t2 - t1);
      }
      return { frames, advance: spread(advance), render: spread(render), total: spread(advance.map((a, i) => a + render[i]!)) };
    },
    stress: (cfg: Partial<StressConfig> | null = {}) => {
      if (cfg === null) {
        STRESS.lights = 0;
        STRESS.particles = 0;
        return { ...STRESS };
      }
      const view = current().camera.view();
      Object.assign(STRESS, { lights: 16, particles: 3000, x: view.x, y: view.y }, cfg);
      return { ...STRESS };
    },
    /** Draw the scene with SCENE_FS patched by [find, replace] pairs (every occurrence; each must match), or the real one (null). */
    sceneVariant: (patches: [string, string][] | null) => {
      if (patches === null) return renderer.sceneVariant(null);
      let fs = SCENE_FS;
      for (const [find, replace] of patches) {
        if (!fs.includes(find)) throw new Error(`sceneVariant: "${find}" is not in the scene shader`);
        fs = fs.split(find).join(replace);
      }
      renderer.sceneVariant(fs);
    },
    info: () => {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        width: renderer.width,
        height: renderer.height,
        renderScale: renderer.renderScale,
        gpu: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "unknown",
        timerQueries: timer.supported,
      };
    },
  });
}

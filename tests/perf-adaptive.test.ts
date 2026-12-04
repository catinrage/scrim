import { describe, expect, test } from "bun:test";
import { FrameCap } from "../src/client/frame-cap";
import { FrameLoop, type LoopedGame } from "../src/client/frame-loop";
import { ADAPT, AdaptiveResolution } from "../src/client/perf";

/** A GPU-bound game: the frame takes `cost(scale)` seconds, never less than one 60 Hz refresh (or the active cap). */
function simulate(
  seconds: number,
  cost: (scale: number, t: number, frame: number) => number,
  start: { adapt?: AdaptiveResolution; target?: { renderScale: number }; capFps?: number } = {},
): { target: { renderScale: number }; adapt: AdaptiveResolution; scales: number[]; changes: number } {
  const target = start.target ?? { renderScale: 1 };
  const adapt = start.adapt ?? new AdaptiveResolution(target);
  const capFps = start.capFps ?? 0;
  const floor = capFps > 0 ? Math.max(1 / 60, 1 / capFps) : 1 / 60;
  const scales: number[] = [];
  let t = 0;
  let frame = 0;
  let changes = 0;
  let last = target.renderScale;
  while (t < seconds) {
    const dt = Math.max(floor, cost(target.renderScale, t, frame++));
    adapt.update(dt, capFps);
    t += dt;
    if (target.renderScale !== last) {
      changes++;
      last = target.renderScale;
      scales.push(last);
    }
  }
  return { target, adapt, scales, changes };
}

/** Fill-bound: the cost scales with the pixel count (scale²). */
const fill = (full: number) => (s: number) => full * s * s;

describe("adaptive resolution (client/perf.ts)", () => {
  test("stays at full resolution while frames fit", () => {
    const r = simulate(120, fill(0.012));
    expect(r.target.renderScale).toBe(1);
    expect(r.changes).toBe(0);
  });

  test("lowers the scale under sustained load until frames fit, then holds", () => {
    const r = simulate(60, fill(0.032));
    const s = r.target.renderScale;
    expect(s).toBeLessThan(1);
    expect(0.032 * s * s).toBeLessThanOrEqual(ADAPT.slow);
    // Settled: no change in the last 30 s.
    const late = simulate(30, fill(0.032), { adapt: r.adapt, target: r.target });
    expect(late.changes).toBe(0);
  });

  test("recovers to full resolution when the load goes away", () => {
    const heavy = simulate(40, fill(0.04));
    expect(heavy.target.renderScale).toBeLessThanOrEqual(0.8);
    const light = simulate(120, fill(0.008), { adapt: heavy.adapt, target: heavy.target });
    expect(light.target.renderScale).toBe(1);
  });

  test("ignores isolated stalls (a GC pause, a busy driver)", () => {
    // 8 ms frames with a 300 ms stall every 2 s and a 900 ms one now and then.
    let next = 2;
    const r = simulate(120, (_s, t) => {
      if (t < next) return 0.008;
      next += 2;
      return Math.floor(t) % 10 === 0 ? 0.9 : 0.3;
    });
    expect(r.target.renderScale).toBe(1);
    expect(r.changes).toBe(0);
  });

  test("ignores a hidden tab's gap", () => {
    const r = simulate(20, (_s, _t, f) => (f === 100 ? 5 : 0.008));
    expect(r.changes).toBe(0);
  });

  test("drops at once when frames are catastrophically slow", () => {
    const target = { renderScale: 1 };
    const adapt = new AdaptiveResolution(target);
    adapt.settle(0);
    // One window of 5 fps frames.
    for (let i = 0; i < 6; i++) adapt.update(0.2);
    expect(target.renderScale).toBeLessThanOrEqual(1 - ADAPT.panicDown + 1e-9);
  });

  test("no oscillation between the thresholds (hysteresis)", () => {
    // 21 ms at full resolution: slower than 60 fps but inside the band: nothing to do.
    const band = simulate(300, fill(0.021));
    expect(band.changes).toBe(0);
    // 25 ms: one step down (20 ms), then steady.
    const once = simulate(300, fill(0.025));
    expect(once.changes).toBe(1);
    expect(once.target.renderScale).toBeCloseTo(0.9, 6);
  });

  test("a raise that fails backs off instead of flapping", () => {
    // A cliff: above 0.9 the frame costs 30 ms, at or below it 12 ms (so it keeps looking like there is headroom).
    const r = simulate(600, (s) => (s > 0.9 + 1e-6 ? 0.03 : 0.012));
    // Without backoff this would try (and fail) every ~21 s: ~28 raises in 10 minutes. Each failure is undone
    // (back to 0.9, not below) and the next try waits twice as long.
    const raises = r.scales.filter((s, i) => i > 0 && s > r.scales[i - 1]!).length;
    expect(raises).toBeLessThanOrEqual(7);
    expect(Math.min(...r.scales)).toBeCloseTo(0.9, 6);
    expect(r.target.renderScale).toBeCloseTo(0.9, 6);
  });

  test("noisy frame times near a threshold do not flap", () => {
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const r = simulate(300, (s) => fill(0.022)(s) * (0.85 + rnd() * 0.3));
    expect(r.changes).toBeLessThanOrEqual(2);
  });

  test("a drop that does not speed frames up is undone (not fill-bound: CPU, driver, another program)", () => {
    // 30 ms whatever the resolution: lowering it would only blur the picture.
    const r = simulate(600, () => 0.03);
    expect(r.target.renderScale).toBe(1);
    // It probes now and then (each futile probe waits twice as long), never ratchets down.
    const drops = r.scales.filter((s, i) => s < (i > 0 ? r.scales[i - 1]! : 1)).length;
    expect(drops).toBeLessThanOrEqual(6);
    expect(Math.min(...r.scales)).toBeGreaterThanOrEqual(0.9 - 1e-9);
  });

  test("partly fill-bound frames still lower the scale as far as it helps", () => {
    const r = simulate(120, (s) => 0.012 + 0.02 * s * s);
    expect(r.target.renderScale).toBeLessThan(1);
    expect(0.012 + 0.02 * r.target.renderScale ** 2).toBeLessThanOrEqual(ADAPT.slow);
  });

  test("respects the quality ceiling (and lowers to it at once)", () => {
    const target = { renderScale: 1 };
    const adapt = new AdaptiveResolution(target);
    adapt.maxScale = 0.75;
    expect(target.renderScale).toBe(0.75);
    const r = simulate(120, fill(0.004), { adapt, target });
    expect(r.target.renderScale).toBe(0.75);
    adapt.maxScale = 1;
    const up = simulate(120, fill(0.004), { adapt, target });
    expect(up.target.renderScale).toBe(1);
  });

  test("a lower ceiling set while a drop is being judged holds (a futile drop is undone only up to it)", () => {
    // Regression: CPU-bound frames (a drop never pays). The scale drops 1 → 0.9, the player picks Low (0.7)
    // before the drop is judged, and the undo used to restore 1.0 above the ceiling, for good.
    const target = { renderScale: 1 };
    const again = new AdaptiveResolution(target);
    const cpu = () => 0.03;
    // Run to the moment of the first drop and set the ceiling right after it.
    let t = 0;
    while (target.renderScale === 1 && t < 30) {
      again.update(0.03);
      t += 0.03;
    }
    expect(target.renderScale).toBeCloseTo(0.9, 6);
    again.maxScale = 0.7;
    expect(target.renderScale).toBe(0.7);
    const after = simulate(400, cpu, { adapt: again, target });
    expect(after.target.renderScale).toBeLessThanOrEqual(0.7);
    expect(Math.max(0.7, ...after.scales)).toBeLessThanOrEqual(0.7);
    const fast = simulate(120, fill(0.004), { adapt: again, target });
    expect(fast.target.renderScale).toBe(0.7);
  });

  test("a ceiling between the dropped and the old scale caps the undo of a futile drop", () => {
    const target = { renderScale: 1 };
    const adapt = new AdaptiveResolution(target);
    while (target.renderScale === 1) adapt.update(0.03);
    expect(target.renderScale).toBeCloseTo(0.9, 6);
    adapt.maxScale = 0.95;
    const after = simulate(400, () => 0.03, { adapt, target });
    expect(Math.max(target.renderScale, ...after.scales)).toBeLessThanOrEqual(0.95);
  });

  test("steady 30 fps frame cap never causes AdaptiveResolution to drop renderScale", () => {
    // 60 Hz display capped to 30 fps (33.3 ms intervals): must hold full scale with zero drops.
    const steady = simulate(120, fill(0.008), { capFps: 30 });
    expect(steady.target.renderScale).toBe(1);
    expect(steady.changes).toBe(0);

    // 165 Hz display driven through real FrameCap at 30 fps (alternating ~30.3 ms / ~36.4 ms intervals).
    const cap = new FrameCap();
    cap.fps = 30;
    const target = { renderScale: 1 };
    const adapt = new AdaptiveResolution(target);
    let last = 0;
    let changes = 0;
    const stepMs = 1000 / 165;
    for (let now = stepMs; now < 120_000; now += stepMs) {
      if (!cap.take(now)) continue;
      const dt = (now - last) / 1000;
      last = now;
      adapt.update(dt, cap.fps);
      if (target.renderScale !== 1) changes++;
    }
    expect(target.renderScale).toBe(1);
    expect(changes).toBe(0);
  });

  test("under a 30 fps cap, genuinely slow GPU frames still drop scale and recover when load clears", () => {
    // 55 ms fill-bound frames exceed 30 fps budget: scale drops until frames fit, then recovers at 30 fps cap.
    const heavy = simulate(60, fill(0.055), { capFps: 30 });
    expect(heavy.target.renderScale).toBeLessThan(1);
    const recovered = simulate(120, fill(0.01), { adapt: heavy.adapt, target: heavy.target, capFps: 30 });
    expect(recovered.target.renderScale).toBe(1);
  });

  test("FrameLoop forwards active cap.fps to perf.update so 30 fps cap stays at renderScale 1", () => {
    const prevRaf = globalThis.requestAnimationFrame;
    let queued: FrameRequestCallback | null = null;
    const step = (now: number): void => {
      const fn = queued;
      queued = null;
      fn?.(now);
    };
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      queued = cb;
      return 1;
    }) as typeof requestAnimationFrame;
    try {
      const target = { renderScale: 1 };
      const perf = new AdaptiveResolution(target);
      const game: LoopedGame = { host: undefined, onReady: () => {}, loadFrame: () => true, advance: () => {}, haltOn: (e) => { throw e; }, enter: () => {} };
      const loop = new FrameLoop(game, { pump: () => {}, markBooted: () => {} }, perf);
      loop.cap.fps = 30;
      loop.start();
      const t0 = performance.now();
      // First frame finishes loading.
      step(t0 + 16);
      // 30 s of 60 Hz display ticks under a 30 fps cap: scale must never drop or oscillate.
      let minScale = target.renderScale;
      for (let i = 2; i <= 1800; i++) {
        step(t0 + i * (1000 / 60));
        if (target.renderScale < minScale) minScale = target.renderScale;
      }
      loop.stop();
      expect(target.renderScale).toBe(1);
      expect(minScale).toBe(1);
    } finally {
      if (prevRaf === undefined) delete (globalThis as Record<string, unknown>).requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
    }
  });
});

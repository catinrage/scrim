import { describe, expect, test } from "bun:test";
import { END_CUT, judge, LEAD, measure } from "../tools/reload-sfx/analyse";
import { cut, levelGain, PEAK_CEILING } from "../tools/reload-sfx/shape";

const RATE = 8000;

/** A take of `seconds`: a decaying click at each of `hits` (s, peak `amp`), a faint hiss under all. */
function take(seconds: number, hits: readonly (readonly [number, number])[], hiss = 0.0005): Float32Array {
  const pcm = new Float32Array(Math.round(seconds * RATE));
  let seed = 1;
  for (let i = 0; i < pcm.length; i++) {
    seed = (seed * 16807) % 2147483647;
    pcm[i] = hiss * ((seed / 2147483647) * 2 - 1);
  }
  for (const [at, amp] of hits) {
    const from = Math.round(at * RATE);
    for (let i = 0; i < 0.08 * RATE && from + i < pcm.length; i++) pcm[from + i]! += amp * Math.exp(-i / (0.01 * RATE)) * (i % 2 === 0 ? 1 : -1);
  }
  return pcm;
}

describe("a take measured", () => {
  test("one sharp click: its hit where it is, quick, one event, short", () => {
    const m = measure(take(1, [[0.2, 0.8]]), RATE);
    expect(m.hit).toBeCloseTo(0.2, 2);
    expect(m.attack).toBeLessThan(0.005);
    expect(m.events).toBe(1);
    expect(m.active).toBeLessThan(0.15);
    expect(m.noise).toBeLessThan(-40);
  });

  test("two clicks apart are two events; one sound's cut ends before the second", () => {
    const pcm = take(1, [
      [0.1, 0.8],
      [0.5, 0.8],
    ]);
    const m = measure(pcm, RATE);
    expect(m.events).toBe(2);
    expect(judge(m, { room: 1, textured: false }).penalty).toBeGreaterThan(judge(measure(take(1, [[0.1, 0.8]]), RATE), { room: 1, textured: false }).penalty);
    const clip = cut(pcm, RATE, m, false);
    expect(clip.length / RATE).toBeLessThan(0.4);
  });

  test("the end click of a generated take is never heard", () => {
    const pcm = take(1, [
      [0.1, 0.8],
      [1 - END_CUT / 2, 0.8],
    ]);
    const m = measure(pcm, RATE);
    expect(m.events).toBe(1);
    expect(m.active).toBeLessThan(0.2);
  });

  test("a soft swell before its hit is cut to a short lead; a slow attack is a fault", () => {
    const pcm = take(1, [[0.4, 0.8]]);
    for (let i = 0; i < 0.2 * RATE; i++) pcm[Math.round(0.2 * RATE) + i]! += 0.1 * (i / (0.2 * RATE)) * (i % 2 === 0 ? 1 : -1);
    const m = measure(pcm, RATE);
    expect(m.onset).toBeLessThan(0.25);
    expect(m.hit).toBeCloseTo(0.4, 2);
    const clip = cut(pcm, RATE, m, false);
    // The hit is within the lead (and the fade-in's preroll) of the clip's start.
    let first = 0;
    while (Math.abs(clip[first]!) < 0.5 * 0.8) first++;
    expect(first / RATE).toBeLessThanOrEqual(LEAD + 0.003);
    const slow = new Float32Array(RATE);
    for (let i = 0; i < 0.3 * RATE; i++) slow[i] = (i / (0.3 * RATE)) * (i % 2 === 0 ? 1 : -1);
    expect(judge(measure(slow, RATE), { room: 1, textured: false }).faults.join()).toContain("soft attack");
  });

  test("the level: one loudness, the peak under the ceiling", () => {
    const loud = take(0.5, [[0.1, 1.4]]);
    const quiet = take(0.5, [[0.1, 0.05]]);
    for (const pcm of [loud, quiet]) {
      const g = levelGain(pcm);
      let peak = 0;
      for (const v of pcm) peak = Math.max(peak, Math.abs(v * g));
      expect(peak).toBeLessThanOrEqual(10 ** (PEAK_CEILING / 20) + 1e-6);
    }
    expect(levelGain(quiet) / levelGain(loud)).toBeCloseTo(1.4 / 0.05, 0);
  });
});

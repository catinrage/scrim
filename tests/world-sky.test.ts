/**
 * Time of day (client/sky.ts): presets, continuity, and the exposure
 * regressions from M0 (golden hour looked pale beige, noon overexposed).
 */
import { describe, expect, test } from "bun:test";
import { darkness, skyAt, skyExposure, TIME_PRESETS } from "../src/client/sky";

const DEG = 180 / Math.PI;
const SAND: readonly [number, number, number] = [0.78, 0.6, 0.4];

/** The composite's tone curve (ACES fit + gamma), per channel. */
const tone = (x: number) => Math.pow(Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))), 1 / 2.2);

/** Displayed colour of flat sand in full sun, and in shadow (sky light only), at an hour. */
function sand(hours: number): { lit: number[]; shade: number[] } {
  const s = skyAt(hours);
  const e = skyExposure(hours);
  const lit = SAND.map((a, i) => tone(a * (s.sunColor[i]! * s.sunDir[2] + s.skyColor[i]!) * e));
  const shade = SAND.map((a, i) => tone(a * s.skyColor[i]! * e));
  return { lit, shade };
}

const saturation = (c: number[]) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);

describe("time of day", () => {
  test("presets: golden hour is the default at 18, low (22°) and orange; noon is high; night is 0", () => {
    expect(TIME_PRESETS).toEqual({ noon: 12, golden: 18, night: 0 });
    const g = skyAt(TIME_PRESETS.golden);
    expect(Math.asin(g.sunDir[2]) * DEG).toBeCloseTo(22, 3);
    expect(g.sunColor[0] / g.sunColor[2]).toBeGreaterThan(4);
    expect(g.sunColor[0]).toBeGreaterThan(g.sunColor[1]);
    expect(Math.asin(skyAt(TIME_PRESETS.noon).sunDir[2]) * DEG).toBeGreaterThan(65);
  });

  test("golden-hour shadows are violet: the sky light is blue first, then red, then green", () => {
    const s = skyAt(TIME_PRESETS.golden).skyColor;
    expect(s[2]).toBeGreaterThan(s[0] * 1.4);
    expect(s[0]).toBeGreaterThan(s[1]);
  });

  test("golden hour is a saturated gold, not pale beige; noon is bright sand, not white", () => {
    const g = sand(TIME_PRESETS.golden);
    expect(saturation(g.lit)).toBeGreaterThan(0.4);
    expect(Math.max(...g.lit)).toBeGreaterThan(0.75);
    const n = sand(TIME_PRESETS.noon);
    expect(Math.max(...n.lit)).toBeLessThan(0.93);
    expect(Math.min(...n.lit)).toBeGreaterThan(0.45);
    expect(saturation(n.lit)).toBeGreaterThan(0.18);
  });

  test("sun and shade are far apart at noon and golden hour (hard, readable shadows)", () => {
    for (const h of [TIME_PRESETS.noon, TIME_PRESETS.golden]) {
      const { lit, shade } = sand(h);
      const l = (c: number[]) => c[0]! * 0.3 + c[1]! * 0.59 + c[2]! * 0.11;
      expect(l(lit) / l(shade)).toBeGreaterThan(1.8);
    }
  });

  test("night is a dim, cold moon: lamps carry the scene", () => {
    const s = skyAt(TIME_PRESETS.night);
    expect(s.sunColor[2]).toBeGreaterThan(s.sunColor[0] * 2);
    expect(Math.max(...sand(TIME_PRESETS.night).lit)).toBeLessThan(0.4);
    expect(darkness(TIME_PRESETS.night)).toBeCloseTo(1, 1);
    expect(darkness(TIME_PRESETS.noon)).toBe(0);
    expect(darkness(TIME_PRESETS.golden)).toBe(0);
  });

  test("the sun direction is a unit vector above the horizon at every hour", () => {
    for (let h = 0; h < 24; h += 0.25) {
      const s = skyAt(h);
      expect(Math.hypot(...s.sunDir)).toBeCloseTo(1, 6);
      expect(s.sunDir[2]).toBeGreaterThan(0);
    }
  });

  test("the hours are continuous: no jumps in light across the whole day, including midnight", () => {
    const step = 0.01;
    for (let h = 0; h < 24; h += step) {
      const a = skyAt(h);
      const b = skyAt(h + step);
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(a.sunColor[i]! - b.sunColor[i]!)).toBeLessThan(0.05);
        expect(Math.abs(a.skyColor[i]! - b.skyColor[i]!)).toBeLessThan(0.01);
        expect(Math.abs(a.sunDir[i]! - b.sunDir[i]!)).toBeLessThan(0.08);
      }
      expect(Math.abs(skyExposure(h) - skyExposure(h + step))).toBeLessThan(0.02);
    }
    expect(skyAt(24).sunColor).toEqual(skyAt(0).sunColor);
    expect(skyAt(-6).timeOfDay).toBeCloseTo(18, 6);
  });
});

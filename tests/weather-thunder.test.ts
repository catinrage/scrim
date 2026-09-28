/**
 * Thunder and lightning (weather round): when strikes come and how they
 * flicker (client/lightning.ts), the light a flash throws
 * (client/weather-sky.ts lightningSky), and the thunder's delay by distance.
 */
import { describe, expect, test } from "bun:test";
import { distanceDelay } from "../src/audio/spatial";
import { LIGHTNING, Lightning, SOUND_SPEED, strikeFlash } from "../src/client/lightning";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { WeatherState } from "../src/client/weather";
import { FLASH_RADIANCE, lightningSky, overcastSky } from "../src/client/weather-sky";

/** A small seeded random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const run = (l: Lightning, seconds: number, storm: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) l.update(1 / 60, storm);
};

describe("strikes", () => {
  test("none without a storm; in a full storm every ten seconds or so, never two closer than the gap", () => {
    const calm = new Lightning(seeded(1));
    run(calm, 300, 0);
    expect(calm.strikes).toHaveLength(0);
    const l = new Lightning(seeded(2));
    const times: number[] = [];
    let last = 0;
    for (let t = 0; t < 600; t += 1 / 60) {
      l.update(1 / 60, 1);
      const s = l.strikes[l.strikes.length - 1];
      if (s && s.id !== last) {
        last = s.id;
        times.push(s.at);
      }
    }
    expect(times.length).toBeGreaterThan(25);
    expect(times.length).toBeLessThan(100);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(LIGHTNING.gap - 1e-9);
  });

  test("a lighter storm strikes less often; by hand only when the scenarios ask", () => {
    const count = (storm: number) => {
      const l = new Lightning(seeded(9));
      let n = 0;
      let last = 0;
      for (let t = 0; t < 900; t += 1 / 30) {
        l.update(1 / 30, storm);
        const s = l.strikes[l.strikes.length - 1];
        if (s && s.id !== last) {
          last = s.id;
          n++;
        }
      }
      return n;
    };
    expect(count(0.3)).toBeLessThan(count(1));
    const l = new Lightning(seeded(4));
    l.auto = false;
    run(l, 120, 1);
    expect(l.strikes).toHaveLength(0);
    l.strike(500, 1);
    expect(l.strikes).toHaveLength(1);
  });

  test("near strikes are bright and light the deck overhead; far ones dim, their light low from the horizon", () => {
    const l = new Lightning(seeded(3));
    const near: number[] = [];
    const far: number[] = [];
    for (let i = 0; i < 200; i++) {
      const s = l.strike();
      expect(s.distance).toBeGreaterThanOrEqual(LIGHTNING.near);
      expect(s.distance).toBeLessThanOrEqual(LIGHTNING.far);
      expect(s.elevation).toBeGreaterThanOrEqual((14 * Math.PI) / 180);
      expect(s.elevation).toBeLessThanOrEqual((66 * Math.PI) / 180);
      expect(s.pulses.length).toBeGreaterThanOrEqual(2);
      expect(s.pulses.length).toBeLessThanOrEqual(4);
      for (let k = 1; k < s.pulses.length; k++) expect(s.pulses[k]![0]).toBeGreaterThan(s.pulses[k - 1]![0]);
      (s.distance < 1000 ? near : far).push(s.strength);
    }
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(near)).toBeGreaterThan(mean(far) * 1.8);
    expect(l.strike(300).elevation).toBeGreaterThan(l.strike(5000).elevation);
  });

  test("a flash flickers: its strokes each flare and die in tens of milliseconds, all gone within a second", () => {
    const s = { id: 1, at: 0, distance: 500, angle: 0, elevation: 1, strength: 1, pulses: [[0, 1], [0.07, 0.8], [0.15, 0.6]] as [number, number][] };
    expect(strikeFlash(s, 0)).toBeGreaterThan(1);
    // Between strokes it dims, then flares again.
    expect(strikeFlash(s, 0.065)).toBeLessThan(strikeFlash(s, 0.0));
    expect(strikeFlash(s, 0.071)).toBeGreaterThan(strikeFlash(s, 0.065));
    expect(strikeFlash(s, 0.9)).toBeLessThan(0.01);
    expect(strikeFlash(s, -0.1)).toBe(0);
    const l = new Lightning(seeded(5));
    l.strike(600, 2);
    expect(l.flash().amount).toBeGreaterThan(0.5);
    run(l, 1.5, 0);
    expect(l.flash().amount).toBe(0);
  });

  test("the weather's storm brings them; a restart forgets them", () => {
    const w = new WeatherState(seeded(6));
    const storm = { weather: "storm" as const, weatherIntensity: 1, windStrength: 11, windFrom: 270 };
    for (let t = 0; t < 120; t += 0.25) w.update(storm, 0.25);
    // Strikes are kept LIGHTNING.keep seconds (for the thunder); their ids count them all.
    expect(w.lightning.strikes.length).toBeGreaterThan(0);
    expect(w.lightning.strikes[w.lightning.strikes.length - 1]!.id).toBeGreaterThan(4);
    w.lightning.clear();
    expect(w.lightning.strikes).toHaveLength(0);
    const rain = new WeatherState(seeded(6));
    for (let t = 0; t < 120; t += 0.25) rain.update({ ...storm, weather: "rain" }, 0.25);
    expect(rain.lightning.strikes).toHaveLength(0);
  });
});

describe("the flash's light", () => {
  test("at night a near flash becomes the light of the world, from its side, with hard shadows", () => {
    const sky = skyAt(TIME_PRESETS.night);
    overcastSky(sky, 1);
    lightningSky(sky, 1, Math.PI / 2, (40 * Math.PI) / 180, 1, 400);
    expect(sky.sunDir[1]).toBeGreaterThan(0.7);
    expect(sky.sunDir[2]).toBeCloseTo(Math.sin((40 * Math.PI) / 180), 6);
    expect(sky.sunColor[2]).toBeGreaterThan(FLASH_RADIANCE * 0.9);
    expect(sky.sunSoftness).toBeLessThan(0.02);
  });

  test("by day the same flash is less of a blow; a faint one leaves the sun where it was; a far one's shadows are softer", () => {
    const night = skyAt(TIME_PRESETS.night);
    lightningSky(night, 1, 0, 0.8, 1);
    const day = skyAt(TIME_PRESETS.noon);
    overcastSky(day, 1);
    lightningSky(day, 1, 0, 0.8, 0);
    expect(day.sunColor[2]).toBeLessThan(night.sunColor[2] * 0.6);
    const faint = skyAt(TIME_PRESETS.noon);
    const dir = [...faint.sunDir];
    lightningSky(faint, 0.01, 2, 0.5, 0);
    expect([...faint.sunDir]).toEqual(dir);
    const near = skyAt(TIME_PRESETS.night);
    const farSky = skyAt(TIME_PRESETS.night);
    lightningSky(near, 1, 0, 0.5, 1, 400);
    lightningSky(farSky, 1, 0, 0.5, 1, 5000);
    expect(farSky.sunSoftness).toBeGreaterThan(near.sunSoftness * 2);
  });

  test("thunder arrives distance / 343 m/s after its flash", () => {
    expect(SOUND_SPEED).toBe(343);
    expect(distanceDelay(1715)).toBeCloseTo(5, 9);
    expect(distanceDelay(343)).toBeCloseTo(1, 9);
  });
});

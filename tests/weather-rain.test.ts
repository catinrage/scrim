/**
 * Rain's pure parts (weather round): the roofs it runs off and their drips
 * (client/weather-roofs.ts, client/systems/weather-drips.ts), how it sounds
 * where one stands (audio/weather-mix.ts) and the texture of its drops
 * (audio/weather-sound.ts), the roofs draining after it, and the budgets of
 * its GPU pass.
 */
import { describe, expect, test } from "bun:test";
import { makeRainTexture } from "../src/audio/weather-sound";
import { emptyWeatherMix, SHELTER_CUTOFF, splashLevel, weatherSoundMix } from "../src/audio/weather-mix";
import { Particles } from "../src/client/particles";
import { RoofDrips } from "../src/client/systems/weather-drips";
import { PRECIP_BUDGET, ROOF_DRAIN, WeatherState } from "../src/client/weather";
import { awningSpots, dripSources, nearest } from "../src/client/weather-roofs";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { GPU_PASSES } from "../src/render/gpu-timer";
import { RAIN_VS, SPLASH_VS } from "../src/render/glsl/weather-precip";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";

const DUST = new GameMap(parseMap(DUST_YARD));

describe("the roofs", () => {
  test("every roof edge on Dust Yard drips outside its covered tile, from the valance where an awning hangs", () => {
    const edges = dripSources(DUST);
    expect(edges.length).toBeGreaterThan(20);
    for (const e of edges) {
      expect(DUST.isCovered(Math.floor(e.x), Math.floor(e.y))).toBe(false);
      expect(DUST.isSolid(Math.floor(e.x), Math.floor(e.y))).toBe(false);
      expect(e.z).toBeLessThanOrEqual(COVERED_ROOF_HEIGHT);
      expect(Math.hypot(e.ax, e.ay)).toBeCloseTo(1, 9);
    }
    // The arcade's front hangs its awnings out past the roof: those drips fall from their valance, lower and further out.
    const front = edges.filter((e) => e.y > 10 && e.y < 10.5 && e.x > 20 && e.x < 33);
    expect(front.length).toBeGreaterThan(5);
    for (const e of front) expect(e.z).toBeLessThan(COVERED_ROOF_HEIGHT);
    expect(awningSpots(DUST).length).toBeGreaterThan(10);
    expect(nearest([{ x: 0, y: 0 }, { x: 3, y: 4 }], 3, 5)).toBeCloseTo(1, 9);
    expect(nearest([], 3, 5)).toBe(Infinity);
  });

  test("drips fall only while the roofs run, in view, and splash where they land", () => {
    const drips = new RoofDrips(DUST);
    const lit = new Particles(3000);
    const rng = new Rng(5);
    const view = { x0: 18, y0: 4, x1: 36, y1: 16 };
    for (let i = 0; i < 60; i++) drips.update(lit, rng, 1 / 60, 0, 2, 1, view);
    expect(lit.count).toBe(0);
    for (let i = 0; i < 60; i++) {
      drips.update(lit, rng, 1 / 60, 1, 2, 1, view);
      lit.update(1 / 60);
    }
    const falling = lit.count;
    expect(falling).toBeGreaterThan(10);
    // Stop the flow: what was falling lands and splashes (a few droplets each), then all is still.
    for (let i = 0; i < 90; i++) {
      drips.update(lit, rng, 1 / 60, 0, 2, 1, view);
      lit.update(1 / 60);
    }
    for (let i = 0; i < 60; i++) lit.update(1 / 60);
    expect(lit.count).toBe(0);
    const far = { x0: 100, y0: 100, x1: 110, y1: 110 };
    const none = new Particles(3000);
    for (let i = 0; i < 60; i++) drips.update(none, rng, 1 / 60, 1, 2, 1, far);
    expect(none.count).toBe(0);
  });

  test("the roofs keep running a while after the rain stops", () => {
    const w = new WeatherState();
    const rain = { weather: "rain" as const, weatherIntensity: 1, windStrength: 3, windFrom: 270 };
    w.update(rain, 1 / 60);
    expect(w.drain).toBe(1);
    const clear = { ...rain, weather: "clear" as const };
    for (let t = 0; t < 20; t += 0.5) w.update(clear, 0.5);
    expect(w.mix.rain).toBeLessThan(0.01);
    expect(w.drain).toBeGreaterThan(0.4);
    for (let t = 0; t < ROOF_DRAIN; t += 0.5) w.update(clear, 0.5);
    expect(w.drain).toBeLessThan(0.01);
  });
});

describe("the sound of rain", () => {
  test("in the open: hiss and patter, no roof; under a roof: drumming overhead and the rain outside muffled", () => {
    const open = weatherSoundMix(1, 0, 1, 0, 50, 50, 0);
    expect(open.hiss).toBe(1);
    expect(open.patter).toBe(1);
    expect(open.roof).toBe(0);
    expect(open.cutoff).toBeGreaterThan(12000);
    const under = weatherSoundMix(1, 0, 1, 1, 50, 50, 0);
    expect(under.roof).toBe(1);
    expect(under.patter).toBeLessThan(0.2);
    expect(under.cutoff).toBeCloseTo(SHELTER_CUTOFF, 6);
    const dry = weatherSoundMix(0, 0, 0, 0, 1, 1, 0);
    expect([dry.hiss, dry.patter, dry.roof, dry.canvas, dry.drips]).toEqual([0, 0, 0, 0, 0]);
  });

  test("canvas patters close to an awning, drips plink close to a roof's edge (and after the rain, while it drains)", () => {
    expect(weatherSoundMix(1, 0, 1, 0, 0.5, 50, 0).canvas).toBe(1);
    expect(weatherSoundMix(1, 0, 1, 0, 8, 50, 0).canvas).toBe(0);
    expect(weatherSoundMix(1, 0, 1, 0, 50, 0.3, 0).drips).toBeGreaterThan(3);
    expect(weatherSoundMix(1, 0, 1, 0, 50, 9, 0).drips).toBe(0);
    expect(weatherSoundMix(0, 0, 0.8, 0, 50, 0.3, 0).drips).toBeGreaterThan(1);
  });

  test("snow hushes the world; running steps splash on wet ground, more in puddles", () => {
    expect(weatherSoundMix(0, 0, 0, 0, 50, 50, 0).hush).toBe(0);
    expect(weatherSoundMix(0, 1, 0, 0, 50, 50, 1).hush).toBe(1);
    expect(splashLevel(0, 0)).toBe(0);
    expect(splashLevel(1, 0)).toBeGreaterThan(0.6);
    expect(splashLevel(1, 1)).toBeGreaterThan(splashLevel(1, 0));
    expect(emptyWeatherMix().hush).toBe(0);
  });

  test("the drop texture rings, normalised and never silent", () => {
    const fake = {
      sampleRate: 8000,
      createBuffer: (_c: number, n: number, sr: number) => {
        const data = new Float32Array(n);
        return { duration: n / sr, getChannelData: () => data } as unknown as AudioBuffer;
      },
    } as unknown as BaseAudioContext;
    const buf = makeRainTexture(fake, 1, 400);
    const d = buf.getChannelData(0);
    let peak = 0;
    let energy = 0;
    for (const v of d) {
      peak = Math.max(peak, Math.abs(v));
      energy += v * v;
    }
    expect(peak).toBeCloseTo(1, 6);
    expect(energy / d.length).toBeGreaterThan(1e-4);
  });
});

describe("the rain's GPU pass", () => {
  test("is timed on its own and budgeted by quality, fewer drops as it eases", () => {
    expect(GPU_PASSES).toContain("weather");
    expect(PRECIP_BUDGET.low.drops).toBeLessThan(PRECIP_BUDGET.medium.drops);
    expect(PRECIP_BUDGET.medium.drops).toBeLessThan(PRECIP_BUDGET.high.drops);
    expect(PRECIP_BUDGET.high.drops).toBeLessThanOrEqual(6000);
  });

  test("no drop falls under a roof (it falls onto it: the roof layer shows it), none below a tile's ground; splashes land on it", () => {
    expect(RAIN_VS).toContain("return z >= t.height && ((t.flags & FLAG_COVERED) == 0 || z >= ROOF_H);");
    expect(RAIN_VS).toContain("if (!openAir(xy, z)");
    expect(SPLASH_VS).toContain("bool roofed = (ti.flags & FLAG_COVERED) != 0;");
    expect(SPLASH_VS).toContain("float ground = roofed ? max(ti.height, ROOF_H) : ti.height;");
  });
});

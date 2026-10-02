/**
 * The client's weather state (client/weather.ts, weather round): presets and
 * intensity, a blend that never pops, the ground's memory (wet, puddles,
 * snow) and the sim rules it hands over (wind, visibility, step hearing).
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import {
  BLEND,
  blowingSnowOf,
  DEFAULT_WIND_FROM,
  dustOf,
  emptyMix,
  extinctionOf,
  MIN_VISIBILITY,
  PRESET_WIND,
  rulesOf,
  stepGround,
  stepHearingOf,
  stepMix,
  visibilityOf,
  WEATHER_KINDS,
  WEATHER_LOOK,
  weatherTarget,
  WeatherState,
  windBearing,
  windVector,
  type GroundState,
  type WeatherKind,
  type WeatherSettings,
} from "../src/client/weather";
import { clearWeatherView } from "../src/client/frame-builder";
import { SCENE_CLEAR_FS, SCENE_FS, SCENE_PART_CLEAR_FS, SCENE_PART_FS, SCENE_PART_NAMES } from "../src/render/glsl/scene";
import { weatherOnScene } from "../src/render/weather";
import { DEFAULT_RULES } from "../src/sim/state";
import { CLEAR_VISIBILITY } from "../src/sim/weather";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

const dry = (): GroundState => ({ wet: 0, puddles: 0, snowCover: 0 });
const pick = (weather: WeatherKind, weatherIntensity = 1, windStrength = PRESET_WIND[weather], windFrom = DEFAULT_WIND_FROM): WeatherSettings => ({
  weather,
  weatherIntensity,
  windStrength,
  windFrom,
});

describe("presets", () => {
  test("every preset has a look and a wind; storms and blizzards blow hard, mist is still", () => {
    for (const k of WEATHER_KINDS) {
      expect(WEATHER_LOOK[k]).toBeDefined();
      expect(PRESET_WIND[k]).toBeGreaterThan(0);
    }
    expect(PRESET_WIND.storm).toBeGreaterThan(PRESET_WIND.rain * 2);
    expect(PRESET_WIND.blizzard).toBeGreaterThan(PRESET_WIND.snow * 3);
    expect(PRESET_WIND.windy).toBeGreaterThan(PRESET_WIND.clear * 3);
    expect(PRESET_WIND.mist).toBeLessThan(PRESET_WIND.clear);
    expect(WEATHER_LOOK.storm.storm).toBe(1);
    expect(WEATHER_LOOK.rain.storm).toBe(0);
  });

  test("the default is the sim's own: clear, the default breeze from the west-north-west", () => {
    const m = weatherTarget({ weather: DEFAULT_SETTINGS.weather, weatherIntensity: DEFAULT_SETTINGS.weatherIntensity, windStrength: DEFAULT_SETTINGS.windStrength, windFrom: DEFAULT_SETTINGS.windFrom });
    expect(DEFAULT_SETTINGS.weather).toBe("clear");
    expect(m.windX).toBeCloseTo(DEFAULT_RULES.windX, 1);
    expect(m.windY).toBeCloseTo(DEFAULT_RULES.windY, 1);
    const rules = rulesOf(m, dry(), { windX: 0, windY: 0, visibility: 0, stepHearing: 0, rain: 0, wet: 0 });
    expect(rules.visibility).toBe(CLEAR_VISIBILITY);
    expect(rules.stepHearing).toBe(1);
  });

  test("intensity scales the preset; none of it is clear weather", () => {
    const full = weatherTarget(pick("rain", 1));
    const half = weatherTarget(pick("rain", 0.5));
    const none = weatherTarget(pick("rain", 0));
    expect(half.rain).toBeCloseTo(full.rain / 2, 9);
    expect(none.rain).toBe(0);
    expect(none.mist).toBe(0);
    expect(weatherTarget(pick("snow", 0.7)).snow).toBeCloseTo(0.7, 9);
  });

  test("the wind blows away from the bearing it comes from", () => {
    const fromWest = windVector(270, 5);
    expect(fromWest.x).toBeCloseTo(5, 9);
    expect(fromWest.y).toBeCloseTo(0, 9);
    const fromTop = windVector(0, 3);
    expect(fromTop.y).toBeCloseTo(3, 9);
    for (const b of [0, 45, 133, 270, 359]) {
      const v = windVector(b, 2);
      expect(windBearing(v.x, v.y)).toBeCloseTo(b, 6);
    }
  });
});

describe("blending", () => {
  test("changing the weather never pops: each part moves a little per frame and gets there", () => {
    const m = emptyMix();
    const target = weatherTarget(pick("storm", 1));
    const dt = 1 / 60;
    let prev = { ...m };
    for (let i = 0; i < 60 * 45; i++) {
      stepMix(m, target, dt);
      for (const k of ["rain", "snow", "mist", "storm", "overcast"] as const) expect(Math.abs(m[k] - prev[k])).toBeLessThanOrEqual(BLEND[k] * dt + 1e-9);
      prev = { ...m };
    }
    expect(m).toEqual(target);
  });

  test("rain comes in over seconds, mist rolls in slower", () => {
    const m = emptyMix();
    stepMix(m, weatherTarget(pick("rain", 1)), 3);
    expect(m.rain).toBeGreaterThan(0.6);
    expect(m.rain).toBeLessThan(0.85);
    const f = emptyMix();
    stepMix(f, weatherTarget(pick("mist", 1)), 3);
    expect(f.mist).toBeLessThan(m.rain);
    expect(f.mist).toBeGreaterThan(0.4);
  });

  test("a paused game (dt 0) holds the weather where it is", () => {
    const m = emptyMix();
    stepMix(m, weatherTarget(pick("snow", 1)), 1);
    const held = { ...m };
    stepMix(m, weatherTarget(pick("clear", 1)), 0);
    expect(m).toEqual(held);
  });

  test("the first frame starts in the weather asked for (a remembered storm is already raining); later changes blend", () => {
    const w = new WeatherState();
    w.update(pick("storm", 1), 1 / 60);
    expect(w.mix.rain).toBe(1);
    w.update(pick("clear", 1), 1 / 60);
    expect(w.mix.rain).toBeGreaterThan(0.95);
  });
});

describe("the ground", () => {
  const rain = weatherTarget(pick("rain", 1));
  const clear = weatherTarget(pick("clear", 1));
  const snow = weatherTarget(pick("snow", 1));
  const run = (g: GroundState, m: ReturnType<typeof weatherTarget>, seconds: number, sun = 0) => {
    for (let t = 0; t < seconds; t += 0.5) stepGround(g, m, 0.5, sun);
    return g;
  };

  test("rain wets it in under a minute; puddles gather later, in a couple of minutes", () => {
    const g = run(dry(), rain, 10);
    expect(g.wet).toBeGreaterThan(0.35);
    expect(g.puddles).toBeLessThan(0.08);
    run(g, rain, 50);
    expect(g.wet).toBeGreaterThan(0.93);
    expect(g.puddles).toBeGreaterThan(0.25);
    run(g, rain, 120);
    expect(g.puddles).toBeGreaterThan(0.8);
  });

  test("after the rain it dries slowly (faster in the sun); puddles never outlast the wet", () => {
    const shade = run(run(dry(), rain, 180), clear, 60);
    const sunny = run(run(dry(), rain, 180), clear, 60, 1);
    expect(shade.wet).toBeGreaterThan(0.6);
    expect(sunny.wet).toBeLessThan(shade.wet);
    expect(shade.puddles).toBeLessThanOrEqual(shade.wet);
    run(shade, clear, 900, 1);
    expect(shade.wet).toBe(0);
    expect(shade.puddles).toBe(0);
  });

  test("a drizzle wets the ground but never floods it", () => {
    const g = run(dry(), weatherTarget(pick("rain", 0.18)), 400);
    expect(g.wet).toBeGreaterThan(0.9);
    expect(g.puddles).toBe(0);
  });

  test("snow settles over a minute or two, melts slowly by itself and fast in rain, and the melt wets the ground", () => {
    const g = run(dry(), snow, 60);
    expect(g.snowCover).toBeGreaterThan(0.4);
    run(g, snow, 180);
    expect(g.snowCover).toBeGreaterThan(0.9);
    expect(g.wet).toBe(0);
    const slow = run({ ...g }, clear, 60);
    const fast = run({ ...g }, rain, 60);
    expect(slow.snowCover).toBeGreaterThan(0.75);
    expect(fast.snowCover).toBeLessThan(slow.snowCover - 0.5);
    expect(slow.wet).toBeGreaterThan(0.1);
  });
});

describe("rules", () => {
  test("visibility: clear air has none; mist the least, then blizzard, storm, rain, snow; never below the floor", () => {
    const vis = (k: WeatherKind, i = 1, ground = dry()) => visibilityOf(extinctionOf(weatherTarget(pick(k, i)), ground));
    expect(vis("clear")).toBe(CLEAR_VISIBILITY);
    expect(vis("mist")).toBeGreaterThan(9);
    expect(vis("mist")).toBeLessThan(11);
    expect(vis("blizzard")).toBeLessThan(vis("storm"));
    expect(vis("storm")).toBeLessThan(vis("rain"));
    expect(vis("rain")).toBeLessThan(vis("snow"));
    expect(vis("snow")).toBeLessThan(40);
    expect(vis("windy")).toBeGreaterThan(40);
    // Thinner mist lets you see further, smoothly.
    let prev = 0;
    for (let i = 1; i >= 0.05; i -= 0.05) {
      const v = vis("mist", i);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(visibilityOf(99)).toBe(MIN_VISIBILITY);
  });

  test("blowing sand needs a strong wind over dry, bare ground; blowing snow needs snow", () => {
    const gale = weatherTarget(pick("windy", 1, 12));
    expect(dustOf(gale, dry())).toBeGreaterThan(0.9);
    expect(dustOf(gale, { wet: 1, puddles: 0, snowCover: 0 })).toBe(0);
    expect(dustOf(weatherTarget(pick("windy", 1, 3)), dry())).toBe(0);
    expect(blowingSnowOf(gale, dry())).toBe(0);
    expect(blowingSnowOf(gale, { wet: 0, puddles: 0, snowCover: 1 })).toBeGreaterThan(0.9);
  });

  test("rain and wind mask footsteps for the bots, within bounds", () => {
    expect(stepHearingOf(weatherTarget(pick("clear")))).toBe(1);
    const rain = stepHearingOf(weatherTarget(pick("rain", 1)));
    const storm = stepHearingOf(weatherTarget(pick("storm", 1)));
    expect(rain).toBeLessThan(0.55);
    expect(storm).toBeLessThan(rain);
    expect(storm).toBeGreaterThanOrEqual(0.3);
  });

  test("WeatherState hands the sim its wind, visibility and hearing as the weather blends in", () => {
    const w = new WeatherState();
    w.update(pick("clear"), 1 / 60);
    expect(w.rules.visibility).toBe(CLEAR_VISIBILITY);
    let prev = CLEAR_VISIBILITY;
    for (let i = 0; i < 60 * 20; i++) {
      w.update(pick("mist", 1), 1 / 60);
      expect(w.rules.visibility).toBeLessThanOrEqual(prev);
      prev = w.rules.visibility;
    }
    expect(w.rules.visibility).toBeLessThan(11);
    expect(Math.hypot(w.rules.windX, w.rules.windY)).toBeCloseTo(PRESET_WIND.mist, 1);
  });
});

describe("clear weather costs the scene nothing", () => {
  /** Does the weather show on the scene (what the renderer asks each frame to pick its scene program)? */
  const onScene = (w: WeatherState): boolean =>
    weatherOnScene({
      ...clearWeatherView(),
      extinction: w.extinction,
      wet: w.ground.wet,
      puddles: w.ground.puddles,
      snowCover: w.ground.snowCover,
      dust: w.dust,
      blowingSnow: w.blowingSnow,
    });
  const after = (first: WeatherKind, seconds: number): WeatherState => {
    const w = new WeatherState();
    for (let t = 0; t < 240; t += 0.5) w.update(pick(first), 0.5);
    for (let t = 0; t < seconds; t += 0.5) w.update(pick("clear"), 0.5);
    return w;
  };

  test("clear weather leaves nothing on the scene; every other weather shows", () => {
    const clear = new WeatherState();
    clear.update(pick("clear"), 1 / 60);
    expect(onScene(clear)).toBe(false);
    expect(weatherOnScene(undefined)).toBe(false);
    for (const k of WEATHER_KINDS) {
      if (k === "clear") continue;
      const w = new WeatherState();
      w.update(pick(k), 1 / 60);
      expect(onScene(w)).toBe(true);
    }
  });

  test("the rain's wet ground and the snow still lying keep it on the scene until they are gone, then it is clear again", () => {
    const rained = after("rain", 120);
    expect(rained.extinction).toBe(0);
    expect(rained.ground.wet).toBeGreaterThan(0);
    expect(onScene(rained)).toBe(true);
    expect(onScene(after("rain", 900))).toBe(false);
    expect(onScene(after("snow", 120))).toBe(true);
    expect(onScene(after("snow", 1500))).toBe(false);
  });

  test("the weather-free scene has none of the weather's code; the renderer draws it whenever the weather does not show", async () => {
    // Every part of the scene (glsl/scene-parts.ts: FXC's backend) and the whole scene in one program (every other).
    const full = [SCENE_FS, ...SCENE_PART_FS];
    const clear = [SCENE_CLEAR_FS, ...SCENE_PART_CLEAR_FS];
    for (const call of ["applySnow(", "applyBlowing(", "applyWeatherSurface("]) {
      for (const fs of full) expect(fs).toContain(call);
      for (const fs of clear) expect(fs).not.toContain(call);
    }
    for (const fs of clear) expect(fs).toContain("#define NO_WEATHER");
    for (const fs of full) expect(fs).not.toContain("#define NO_WEATHER");
    const renderer = await Bun.file(new URL("../src/render/renderer.ts", import.meta.url)).text();
    // The lean copies are drawn while neither the weather nor a light crossing smoke shows (smoke-lights round).
    expect(renderer).toContain("const weather = weatherOnScene(view.weather) || lightsCrossSmoke(view.lights);");
    expect(renderer).toContain("this.weatherShows = weather && programs.weatherReady(view, this.weather.programsFor(view.weather));");
    expect(renderer).toContain("for (const pair of programs.scenes) {");
    expect(renderer).toContain("const p = programs.weatherFree.pick(pair, this.weatherShows);");
    // Each scene program is a pair: itself and its weather-free copy, both required (render/renderer-programs.ts).
    const fxc = new Map(rendererPrograms(D3D11_RENDERER).map((s) => [s.label, s]));
    SCENE_PART_NAMES.forEach((name, k) => {
      expect([fxc.get(`scene-${name}`)?.fs, fxc.get(`scene-${name}`)?.required]).toEqual([SCENE_PART_FS[k]!, true]);
      expect([fxc.get(`scene-${name}:clear`)?.fs, fxc.get(`scene-${name}:clear`)?.required]).toEqual([SCENE_PART_CLEAR_FS[k]!, true]);
    });
    const whole = new Map(rendererPrograms("").map((s) => [s.label, s]));
    expect([whole.get("scene")?.fs, whole.get("scene")?.required]).toEqual([SCENE_FS, true]);
    expect([whole.get("scene:clear")?.fs, whole.get("scene:clear")?.required]).toEqual([SCENE_CLEAR_FS, true]);
  });
});

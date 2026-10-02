/**
 * The weather round's light, panel and ears (pure parts): the overcast sky
 * (client/weather-sky.ts), the panel's words and the remembered settings
 * (ui/weather-format.ts, client/config/store.ts), and the wind bed's loudness and the
 * day's sounds in rain (audio/ambience-mix.ts).
 */
import { describe, expect, test } from "bun:test";
import { ambienceMix, weatherAmbience, windLoudness } from "../src/audio/ambience-mix";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { DEFAULT_WIND_FROM, MAX_WIND, WEATHER_KINDS } from "../src/client/weather";
import { gustOf, OVERCAST_SOFTNESS, OVERCAST_SUN, overcastExposure, overcastSky } from "../src/client/weather-sky";
import { keptFields, SettingsStore, type SettingStorage } from "../src/client/config/store";
import { beaufort, compassPoint, intensityText, windFromText, windText } from "../src/ui/weather-format";

const lum = (c: readonly number[]) => c[0]! * 0.2126 + c[1]! * 0.7152 + c[2]! * 0.0722;

describe("overcast light", () => {
  test("clear skies are untouched", () => {
    const a = skyAt(TIME_PRESETS.golden);
    const b = skyAt(TIME_PRESETS.golden);
    overcastSky(b, 0);
    expect(b).toEqual(a);
  });

  test("a full deck leaves the sun OVERCAST_SUN of itself, blurs its shadows, and lights the sky grey and even", () => {
    for (const hour of [TIME_PRESETS.noon, TIME_PRESETS.golden]) {
      const clear = skyAt(hour);
      const deck = skyAt(hour);
      overcastSky(deck, 1);
      expect(lum(deck.sunColor)).toBeCloseTo(lum(clear.sunColor) * OVERCAST_SUN, 6);
      expect(deck.sunSoftness).toBeCloseTo(OVERCAST_SOFTNESS, 9);
      // The deck's own light is brighter than the clear sky's (sunlight scattered down through it)…
      expect(lum(deck.skyColor)).toBeGreaterThan(lum(clear.skyColor));
      // …and nearly grey, a touch cool.
      const [r, g, b] = deck.skyColor;
      expect(Math.max(r, g, b) / Math.min(r, g, b)).toBeLessThan(1.35);
      expect(b).toBeGreaterThan(r);
      expect(lum(deck.groundColor)).toBeLessThan(lum(clear.groundColor) * 0.35);
      expect(deck.heat).toBe(0);
    }
  });

  test("at night a deck hides the moon and leaves it darker", () => {
    const clear = skyAt(TIME_PRESETS.night);
    const deck = skyAt(TIME_PRESETS.night);
    overcastSky(deck, 1);
    expect(lum(deck.sunColor)).toBeLessThan(lum(clear.sunColor) * 0.2);
    expect(lum(deck.skyColor)).toBeLessThan(lum(clear.skyColor) * 1.6);
  });

  test("the eye opens up under a deck by day, not at night; the wind reads 0.33 in the default breeze", () => {
    expect(overcastExposure(0, 1)).toBe(1);
    expect(overcastExposure(1, 1)).toBeGreaterThan(1.3);
    expect(overcastExposure(1, 0)).toBe(1);
    expect(gustOf(2)).toBeCloseTo(1 / 3, 9);
    expect(gustOf(40)).toBe(1.8);
  });
});

describe("the panel's words", () => {
  test("Beaufort names by wind speed", () => {
    expect(beaufort(0)).toBe("calm");
    expect(beaufort(2)).toBe("light breeze");
    expect(beaufort(9)).toBe("fresh breeze");
    expect(beaufort(14)).toBe("near gale");
    expect(beaufort(MAX_WIND)).toBe("gale");
    expect(windText(3.5)).toBe("3.5 m/s · gentle breeze");
  });

  test("the compass point the wind comes from", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(90)).toBe("E");
    expect(compassPoint(DEFAULT_WIND_FROM)).toBe("WNW");
    expect(compassPoint(359)).toBe("N");
    expect(windFromText(270)).toBe("W · 270°");
  });

  test("how heavy a preset is", () => {
    expect(intensityText("rain", 0.9)).toBe("90 % · heavy");
    expect(intensityText("mist", 0.2)).toBe("20 % · thin");
    expect(intensityText("clear", 0.5)).toBe("50 %");
  });
});

describe("remembered weather", () => {
  const memory = (): SettingStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };

  test("the weather, its intensity and the wind outlive the page", () => {
    const store = memory();
    const settings = { ...DEFAULT_SETTINGS, weather: "blizzard" as const, weatherIntensity: 0.6, windStrength: 13, windFrom: 45 };
    const kept = new SettingsStore(store);
    for (const [id, v] of [["env.weather", settings.weather], ["env.weather_intensity", settings.weatherIntensity], ["env.wind", settings.windStrength], ["env.wind_from", settings.windFrom]] as const) expect(kept.set(id, v)).toBe(v);
    const fresh = { ...DEFAULT_SETTINGS, ...new SettingsStore(store).fields() };
    expect([fresh.weather, fresh.weatherIntensity, fresh.windStrength, fresh.windFrom]).toEqual(["blizzard", 0.6, 13, 45]);
    expect(keptFields(settings).weather).toBe("blizzard");
  });

  test("bad stored values are dropped or clamped", () => {
    const p = keptFields({ weather: "hail", weatherIntensity: 3, windStrength: -4, windFrom: 400 });
    expect(p.weather).toBeUndefined();
    expect(p.weatherIntensity).toBe(1);
    expect(p.windStrength).toBe(0);
    // (The compass ends a degree short of where it began.)
    expect(p.windFrom).toBe(359);
    for (const k of WEATHER_KINDS) expect(keptFields({ weather: k }).weather).toBe(k);
  });
});

describe("the wind and the day's sounds", () => {
  test("the wind bed is as loud as ever in the default breeze, louder in a gale, silent in still air", () => {
    expect(windLoudness(2)).toBeCloseTo(1, 9);
    expect(windLoudness(12)).toBeGreaterThan(2.5);
    expect(windLoudness(40)).toBe(3);
    expect(windLoudness(0)).toBe(0);
  });

  test("birds and crickets hush in rain and snow; the wind stays", () => {
    const day = weatherAmbience(ambienceMix(TIME_PRESETS.golden, false, 0), 2, 1);
    expect(day.birds).toBeLessThan(0.1);
    expect(day.wind).toBeCloseTo(1, 9);
    const night = weatherAmbience(ambienceMix(TIME_PRESETS.night, false, 0), 2, 0.8);
    expect(night.crickets).toBe(0);
    const dry = weatherAmbience(ambienceMix(TIME_PRESETS.golden, false, 0), 2, 0);
    expect(dry.birds).toBeGreaterThan(0.9);
  });
});

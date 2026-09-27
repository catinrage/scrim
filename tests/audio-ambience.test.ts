import { describe, expect, test } from "bun:test";
import { LAMP_FAR, SHELTERED_WIND, ambienceMix, daylight, lampHum } from "../src/audio/ambience-mix";
import { TIME_PRESETS } from "../src/client/sky";

describe("time-of-day ambience", () => {
  test("noon: birds, no crickets; night: crickets, no birds; wind always", () => {
    const noon = ambienceMix(TIME_PRESETS.noon, false, 0);
    const night = ambienceMix(TIME_PRESETS.night, false, 0);
    expect(noon.birds).toBe(1);
    expect(noon.crickets).toBe(0);
    expect(night.birds).toBe(0);
    expect(night.crickets).toBe(1);
    expect(noon.wind).toBeGreaterThan(0);
    expect(night.wind).toBeGreaterThan(0);
  });

  test("golden hour (the default, 18:00) is still day: birds", () => {
    const golden = ambienceMix(TIME_PRESETS.golden, false, 0);
    expect(golden.birds).toBeGreaterThan(0.9);
    expect(golden.crickets).toBe(0);
  });

  test("dusk crossfades birds into crickets, and dawn back", () => {
    const dusk = ambienceMix(19.8, false, 0);
    expect(dusk.birds).toBeGreaterThan(0);
    expect(dusk.crickets).toBeGreaterThan(0);
    let last = 1;
    for (let h = 18; h <= 21; h += 0.25) {
      expect(daylight(h)).toBeLessThanOrEqual(last + 1e-12);
      last = daylight(h);
    }
    expect(daylight(4)).toBe(0);
    expect(daylight(8)).toBe(1);
  });

  test("hours wrap: 24 and -1 are midnight and 23:00", () => {
    expect(daylight(24)).toBe(daylight(0));
    expect(daylight(-1)).toBe(daylight(23));
  });

  test("a covered roof shelters from the wind without silencing it", () => {
    expect(ambienceMix(12, true, 0).wind).toBe(SHELTERED_WIND);
    expect(ambienceMix(12, false, 0).wind).toBe(1);
  });

  test("lamps hum close up and fall silent a few metres away", () => {
    const lamps = [{ x: 10, y: 10 }];
    expect(lampHum(10.5, 10, lamps)).toBe(1);
    expect(lampHum(13, 10, lamps)).toBeGreaterThan(0);
    expect(lampHum(10 + LAMP_FAR, 10, lamps)).toBe(0);
    expect(lampHum(10, 10, [])).toBe(0);
    expect(ambienceMix(0, false, lampHum(11, 10, lamps)).hum).toBeGreaterThan(0.9);
  });

  test("an unlit lamp does not hum: lamps burn from dusk to dawn", () => {
    expect(ambienceMix(12, false, 1).hum).toBe(0);
    expect(ambienceMix(0, false, 1).hum).toBe(1);
    const dusk = ambienceMix(19.5, false, 1).hum;
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(1);
  });
});

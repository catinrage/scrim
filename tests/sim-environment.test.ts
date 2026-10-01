/**
 * The environment as sim state (sim/environment.ts; docs/plan M3.2): the
 * hour, the moon and the weather are set by actions and moved by the sim, a
 * tick at a time; the dark, the gloom, the bots' flashlights, the wind, the
 * visibility, the hearing, rain and wet follow from it in the sim. A bare
 * sim has none, and its rules stay as they were given.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { cleanAction, type SimAction } from "../src/sim/actions";
import { darknessAt, DAY_KEYS, DEFAULT_HOUR, flashlightsAt, gloomAt, hoursBetween, moonShareAt } from "../src/sim/daylight";
import { ENV_RULES, HOUR_SNAP } from "../src/sim/environment";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES } from "../src/sim/state";
import { SANDBOX } from "../src/sim/teams/mode-sandbox";
import { TICK_DT } from "../src/sim/types";
import { CLEAR_VISIBILITY, DEFAULT_WIND } from "../src/sim/weather";
import { cleanMix, DEFAULT_WEATHER, emptyMix, PRESET_WIND, rulesOf, stepGround, stepMix, weatherSettings, weatherTarget, type WeatherMix } from "../src/sim/weather-mix";
import { withTestMode } from "./test-kinds";

const MAP = parseMap(DUST_YARD);
const NONE = new Map();
const STORM = weatherTarget({ weather: "storm", weatherIntensity: 0.75, windStrength: PRESET_WIND.storm, windFrom: 200 });

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) sim.step(NONE);
};

describe("the day's light is the sim's rule", () => {
  test("dark at night and by dusk, light at noon and at golden hour", () => {
    expect(darknessAt(0)).toBe(1);
    expect(darknessAt(12)).toBe(0);
    expect(darknessAt(DEFAULT_HOUR)).toBe(0);
    expect(darknessAt(19.5)).toBeGreaterThan(0.7);
    expect(darknessAt(24)).toBe(darknessAt(0));
    expect(darknessAt(-3)).toBe(darknessAt(21));
    expect(flashlightsAt(0) && flashlightsAt(4) && flashlightsAt(19.5)).toBe(true);
    expect(flashlightsAt(8) || flashlightsAt(12) || flashlightsAt(18)).toBe(false);
  });

  test("the gloom is the moon's share of the light, less the moonlight", () => {
    expect(moonShareAt(0)).toBe(1);
    expect(moonShareAt(12)).toBe(0);
    expect(gloomAt(0, 1)).toBe(0);
    expect(gloomAt(0, 0)).toBe(1);
    expect(gloomAt(0, 0.25)).toBeCloseTo(0.75, 12);
    expect(gloomAt(12, 0)).toBe(0);
  });

  test("the keys run through the day in order, from midnight to midnight", () => {
    expect(DAY_KEYS[0]!.hour).toBe(0);
    expect(DAY_KEYS.at(-1)!.hour).toBe(24);
    for (let i = 1; i < DAY_KEYS.length; i++) expect(DAY_KEYS[i]!.hour).toBeGreaterThan(DAY_KEYS[i - 1]!.hour);
  });
});

describe("a sim without an environment", () => {
  test("has none, and its rules stay as they were given, tick after tick", () => {
    const given = { windX: 3, windY: -1, visibility: 14, stepHearing: 0.5, rain: 0.7, wet: 0.4, dark: 0.9, gloom: 0.6, botFlashlights: true };
    const sim = new Sim(MAP, { seed: 3, rules: given });
    expect(sim.state.env).toBeNull();
    run(sim, 64);
    expect(sim.rules).toMatchObject(given);
    sim.dispatch({ type: "setRules", rules: { visibility: 9, dark: 0.2 } });
    run(sim, 4);
    expect(sim.rules.visibility).toBe(9);
    expect(sim.rules.dark).toBe(0.2);
  });
});

describe("the hour and the moon", () => {
  test("a sim made with an environment has its rules from the start", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 0, moonlight: 0.25 } });
    expect(sim.state.env).toMatchObject({ hour: 0, moonlight: 0.25 });
    expect(sim.rules.dark).toBe(1);
    expect(sim.rules.gloom).toBeCloseTo(0.75, 12);
    expect(sim.rules.botFlashlights).toBe(true);
    // No weather named: clear air on the rules' wind.
    expect(sim.rules.windX).toBe(DEFAULT_WIND.x);
    expect(sim.rules.windY).toBe(DEFAULT_WIND.y);
    expect(sim.rules.visibility).toBe(CLEAR_VISIBILITY);
    expect(sim.rules.stepHearing).toBe(1);
  });

  test("setTimeOfDay turns it: the dark rules follow at once, and bots light up within the tick", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 12 } });
    const bot = sim.addSoldier({ name: "Viper", team: 1, isBot: true });
    run(sim, 2);
    expect(sim.rules.dark).toBe(0);
    expect(bot.flashlight).toBe(false);
    expect(sim.dispatch({ type: "setTimeOfDay", hour: 0, moonlight: 0 })).toBe(true);
    expect(sim.rules).toMatchObject({ dark: 1, gloom: 1, botFlashlights: true });
    run(sim, 2);
    expect(bot.flashlight).toBe(true);
    // The hour alone leaves the moon as it was; hours wrap into the day.
    sim.dispatch({ type: "setTimeOfDay", hour: 36 });
    expect(sim.state.env).toMatchObject({ hour: 12, moonlight: 0 });
    expect(sim.rules).toMatchObject({ dark: 0, gloom: 0, botFlashlights: false });
  });

  test("on a bare sim the action makes an environment: golden hour's weather, the rules' wind", () => {
    const sim = new Sim(MAP, { seed: 3, rules: { windX: 4, windY: 0 } });
    sim.dispatch({ type: "setTimeOfDay", hour: 22 });
    expect(sim.state.env).toMatchObject({ hour: 22, moonlight: 1 });
    expect(sim.state.env!.mix).toEqual({ ...emptyMix(), windX: 4, windY: 0 });
    expect(sim.rules.dark).toBe(1);
    expect(sim.rules.windX).toBe(4);
  });
});

describe("the hour turns in the sim, a tick at a time", () => {
  test("setTimeOfDay with an ease heads for the hour the short way round the clock, and is there in a few seconds", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 21 } });
    expect(sim.state.env).toMatchObject({ hour: 21, hourTarget: 21, hourEase: 0 });
    expect(sim.dispatch({ type: "setTimeOfDay", hour: 2, ease: 2 })).toBe(true);
    // Nothing jumps: the sky starts to turn with the next tick.
    expect(sim.state.env).toMatchObject({ hour: 21, hourTarget: 2, hourEase: 2 });
    run(sim, 1);
    // On past midnight (21 → 2 is five hours forward), not back through the afternoon; a share of what is left a tick.
    expect(sim.state.env!.hour).toBeCloseTo(21 + 5 * 2 * TICK_DT, 12);
    let last = sim.state.env!.hour;
    let wrapped = 0;
    for (let i = 0; i < 64 * 6 && sim.state.env!.hourEase > 0; i++) {
      run(sim, 1);
      const h = sim.state.env!.hour;
      // Forward all the way, slowing; over midnight once.
      const step = hoursBetween(last, h);
      expect(step).toBeGreaterThan(0);
      if (h < last) wrapped++;
      last = h;
    }
    expect(wrapped).toBe(1);
    expect(sim.state.env).toMatchObject({ hour: 2, hourTarget: 2, hourEase: 0 });
    expect(sim.state.tick).toBeLessThan(64 * 5);
    // At rest it stays there, and the dark rules are the hour's.
    const hash = sim.stateHash();
    run(sim, 3);
    expect(sim.state.env!.hour).toBe(2);
    expect(sim.rules).toMatchObject({ dark: darknessAt(2), botFlashlights: true });
    expect(sim.stateHash()).not.toBe(hash);
    expect(HOUR_SNAP).toBeLessThan(0.01);
  });

  test("the rules follow the hour as it turns; back the other way round when that is shorter", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 1 } });
    expect(sim.rules.dark).toBe(1);
    sim.dispatch({ type: "setTimeOfDay", hour: 19, ease: 4 });
    run(sim, 8);
    // 1 → 19 is six hours back: through midnight, not eighteen hours forward through noon.
    expect(sim.state.env!.hour).toBeGreaterThan(19);
    expect(sim.state.env!.hour).toBeLessThan(24);
    expect(sim.rules.dark).toBe(darknessAt(sim.state.env!.hour));
    run(sim, 64 * 4);
    expect(sim.state.env!.hour).toBe(19);
  });

  test("an hour set without an ease is the hour at once, and ends a turn under way; so does a reset keep where it had got to", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 6 } });
    sim.dispatch({ type: "setTimeOfDay", hour: 12, ease: 1 });
    run(sim, 10);
    expect(sim.state.env!.hour).toBeGreaterThan(6);
    expect(sim.state.env!.hour).toBeLessThan(12);
    sim.dispatch({ type: "setTimeOfDay", hour: 15 });
    expect(sim.state.env).toMatchObject({ hour: 15, hourTarget: 15, hourEase: 0 });
    run(sim, 10);
    expect(sim.state.env!.hour).toBe(15);
    // A turn under way goes on through a reset (the environment stays as it is).
    sim.dispatch({ type: "setTimeOfDay", hour: 18, ease: 1 });
    run(sim, 5);
    const at = sim.state.env!.hour;
    sim.reset();
    expect(sim.state.env).toMatchObject({ hour: at, hourTarget: 18, hourEase: 1 });
  });

  test("the same turn whatever the frames: an action in the session's log replays to the same hash", () => {
    const play = (): Sim => {
      const sim = new Sim(MAP, { seed: 9, env: { hour: 21 } });
      sim.addSoldier({ name: "A", team: 0 });
      run(sim, 5);
      sim.dispatch({ type: "setTimeOfDay", hour: 9.5, ease: 2 });
      run(sim, 400);
      return sim;
    };
    const a = play();
    const b = play();
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.actionLog.filter((l) => l.action.type === "setTimeOfDay")).toHaveLength(1);
    // The sim's maths here is plain arithmetic: nothing an engine could round differently.
    expect(a.state.env!.hour).toBe(9.5);
  });
});

describe("the weather eases in the sim, a tick at a time", () => {
  test("toward the target an action set, exactly as the mix's own steps", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 12, weather: DEFAULT_WEATHER } });
    const start = { ...sim.state.env!.mix };
    expect(start).toEqual(weatherTarget(DEFAULT_WEATHER));
    sim.dispatch({ type: "setWeatherTarget", target: STORM });
    // Nothing moves until a tick runs.
    expect(sim.state.env!.mix).toEqual(start);
    expect(sim.state.env!.target).toEqual(STORM);
    const mix: WeatherMix = { ...start };
    const ground = { wet: 0, puddles: 0, snowCover: 0 };
    const rules = { windX: 0, windY: 0, visibility: 0, stepHearing: 0, rain: 0, wet: 0 };
    for (let t = 1; t <= 64 * 20; t++) {
      sim.step(NONE);
      stepMix(mix, STORM, TICK_DT);
      stepGround(ground, mix, TICK_DT, 1 - darknessAt(12));
      rulesOf(mix, ground, rules);
      if (t % 64 !== 0) continue;
      expect(sim.state.env!.mix).toEqual(mix);
      expect(sim.state.env!.ground).toEqual(ground);
      expect(sim.rules).toMatchObject(rules);
    }
    // Twenty seconds in, the storm is there: it rains, the ground is wet, bots see and hear less far.
    expect(sim.state.env!.mix.rain).toBeCloseTo(STORM.rain, 3);
    expect(sim.state.env!.ground.wet).toBeGreaterThan(0.4);
    expect(sim.rules.visibility).toBeLessThan(40);
    expect(sim.rules.stepHearing).toBeLessThan(0.6);
    expect(sim.rules.rain).toBe(sim.state.env!.mix.rain);
  });

  test("it reaches its target and rests there: the mix stops changing, the hash with it", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 12 } });
    sim.dispatch({ type: "setWeatherTarget", target: weatherTarget({ weather: "windy", weatherIntensity: 1, windStrength: 9, windFrom: 90 }) });
    run(sim, 64 * 40);
    expect(sim.state.env!.mix).toEqual(sim.state.env!.target);
    const mix = JSON.stringify(sim.state.env!.mix);
    run(sim, 64);
    expect(JSON.stringify(sim.state.env!.mix)).toBe(mix);
  });

  test("settleWeather (debug) jumps to the target and sets the ground", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 0 } });
    sim.dispatch({ type: "setWeatherTarget", target: STORM });
    sim.dispatch({ type: "settleWeather", ground: { wet: 1, puddles: 0.6 } });
    expect(sim.state.env!.mix).toEqual(STORM);
    expect(sim.state.env!.ground).toEqual({ wet: 1, puddles: 0.6, snowCover: 0 });
    expect(sim.rules.rain).toBe(STORM.rain);
    expect(sim.rules.wet).toBe(1);
    expect(sim.rules.windX).toBe(STORM.windX);
  });

  test("the same session gives the same hashes whether an action is dispatched or handed to the step", () => {
    const hashes = (handed: boolean): number[] => {
      const sim = new Sim(MAP, { seed: 3, env: { hour: 18 } });
      sim.addSoldier({ name: "Viper", team: 1, isBot: true });
      const out: number[] = [];
      for (let t = 1; t <= 200; t++) {
        const actions: SimAction[] = t === 20 ? [{ type: "setWeatherTarget", target: STORM }] : t === 90 ? [{ type: "setTimeOfDay", hour: 1, moonlight: 0.3 }] : [];
        if (handed) sim.step(NONE, actions);
        else {
          for (const a of actions) sim.dispatch(a);
          sim.step(NONE);
        }
        out.push(sim.stateHash());
      }
      return out;
    };
    expect(hashes(true)).toEqual(hashes(false));
  });
});

describe("the environment owns the rules that follow from it", () => {
  test("a setRules action leaves them alone, and changes the rest", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 12 } });
    sim.dispatch({ type: "setRules", rules: { dark: 1, gloom: 1, botFlashlights: true, windX: 20, windY: 20, visibility: 3, stepHearing: 0.1, rain: 1, wet: 1, godMode: true } });
    expect(sim.rules.godMode).toBe(true);
    for (const k of ENV_RULES) expect({ k, v: sim.rules[k] }).toEqual({ k, v: { ...DEFAULT_RULES }[k] });
    run(sim, 3);
    expect(sim.rules.dark).toBe(0);
    expect(sim.rules.visibility).toBe(CLEAR_VISIBILITY);
  });

  test("a reset keeps the hour, the weather and the ground", () => {
    const sim = new Sim(MAP, { seed: 3, env: { hour: 2, moonlight: 0.4, weather: { weather: "rain" } } });
    sim.addSoldier({ name: "A", team: 0 });
    run(sim, 64 * 5);
    const env = JSON.stringify(sim.state.env);
    expect(sim.state.env!.ground.wet).toBeGreaterThan(0);
    sim.reset();
    expect(sim.state.tick).toBe(0);
    expect(JSON.stringify(sim.state.env)).toBe(env);
    expect(sim.rules.dark).toBe(1);
  });
});

describe("a mode may bring its own environment", () => {
  const NIGHT = withTestMode({ ...SANDBOX, id: "test-night", name: "Night", env: { hour: 0, moonlight: 0.2 } });

  test("a sim of it is at its hour from the start; the options go over it part by part", () => {
    const sim = new Sim(MAP, { seed: 3, mode: NIGHT.id });
    expect(sim.state.env).toMatchObject({ hour: 0, moonlight: 0.2 });
    expect(sim.rules).toMatchObject({ dark: 1, botFlashlights: true });
    expect(sim.rules.gloom).toBeCloseTo(0.8, 12);
    const noon = new Sim(MAP, { seed: 3, mode: NIGHT.id, env: { hour: 12 } });
    expect(noon.state.env).toMatchObject({ hour: 12, moonlight: 0.2 });
    expect(noon.rules.dark).toBe(0);
  });
});

describe("the environment's actions are checked", () => {
  test("an hour or a mix that is no number is refused; a mix is held to its ranges", () => {
    expect(cleanAction({ type: "setTimeOfDay", hour: Number.NaN })).toBeNull();
    expect(cleanAction({ type: "setTimeOfDay", hour: 3, moonlight: Number.POSITIVE_INFINITY })).toBeNull();
    // An ease is a rate: a positive number, or not there.
    for (const ease of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(cleanAction({ type: "setTimeOfDay", hour: 3, ease })).toBeNull();
    expect(cleanAction({ type: "setTimeOfDay", hour: 3, ease: 2 })).toEqual({ type: "setTimeOfDay", hour: 3, ease: 2 });
    expect(cleanAction({ type: "setTimeOfDay", hour: 3 })).toEqual({ type: "setTimeOfDay", hour: 3 });
    expect(cleanAction({ type: "setWeatherTarget", target: { ...STORM, rain: Number.NaN } })).toBeNull();
    expect(cleanAction({ type: "setWeatherTarget", target: {} as WeatherMix })).toBeNull();
    expect(cleanAction({ type: "settleWeather", ground: { wet: Number.NaN } })).toBeNull();
    expect(cleanMix({ rain: 4, snow: -1, mist: 0.5, storm: 0, overcast: 2, windX: 300, windY: 400 })).toEqual({ rain: 1, snow: 0, mist: 0.5, storm: 0, overcast: 1, windX: 36, windY: 48 });
    const sim = new Sim(MAP, { seed: 3 });
    sim.dispatch({ type: "setTimeOfDay", hour: 5, moonlight: 7 });
    expect(sim.state.env!.moonlight).toBe(1);
    sim.dispatch({ type: "settleWeather", ground: { wet: 9, snowCover: -2 } });
    expect(sim.state.env!.ground).toEqual({ wet: 1, puddles: 0, snowCover: 0 });
  });

  test("a weather asked for in part takes the default's knobs and its preset's wind", () => {
    expect(weatherSettings()).toEqual(DEFAULT_WEATHER);
    expect(weatherSettings({ weather: "blizzard" })).toEqual({ weather: "blizzard", weatherIntensity: DEFAULT_WEATHER.weatherIntensity, windStrength: PRESET_WIND.blizzard, windFrom: DEFAULT_WEATHER.windFrom });
    expect(weatherSettings({ weather: "mist", windStrength: 3, windFrom: 10, weatherIntensity: 0.2 })).toEqual({ weather: "mist", weatherIntensity: 0.2, windStrength: 3, windFrom: 10 });
    expect(weatherSettings({ weather: "hail" as never }).weather).toBe("clear");
  });
});

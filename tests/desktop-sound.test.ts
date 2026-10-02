/**
 * The desktop app's sound check (desktop/sound-check.ts): the scripted minute it has the page play
 * (desktop/sound-report.ts) — the phases in their order, and the page scripts, which no type ties to the game: these
 * do — and the judgement of what the page's meter kept (desktop/sound-summary.ts), on reports made by hand.
 */
import { describe, expect, test } from "bun:test";
import type { GuardStats } from "../src/audio/guard";
import { METER_TAPS, type MeterPhase, type MeterReport, type MeterTap, type TapLevels } from "../src/audio/meter";
import { keyScript, LAYER_SCRIPT, OVERLAY_KEYS } from "../desktop/frames";
import { SECOND_MATCH, SOUND_WEATHERS, soundOptions, soundReport, type SoundRun } from "../desktop/sound-report";
import { faultProblems, guardLine, RAINY, soundLines, soundProblems } from "../desktop/sound-summary";
import { GAME_OPTIONS } from "../src/client/url-options";
import { WEATHER_KINDS } from "../src/sim/weather-mix";

const source = (file: string): Promise<string> => Bun.file(new URL(`../${file}`, import.meta.url)).text();

const quiet = (): TapLevels => ({ peak: 0, rms: 0, bad: 0, badReadings: 0, firstBad: -1 });
const NO_GUARD: GuardStats = { restarts: 0, first: null, last: null, silenced: [] };

/** A phase as the meter keeps it: `seconds` of readings every 20 ms, each tap quiet unless given. */
function phase(name: string, at: number, seconds: number, taps: Partial<Record<MeterTap, Partial<TapLevels>>> = {}, held = false): MeterPhase {
  const all = Object.fromEntries(METER_TAPS.map((tap) => [tap, { ...quiet(), ...taps[tap] }])) as Record<MeterTap, TapLevels>;
  const readings = Math.round(seconds * 50);
  return { name, from: at * 1000, to: (at + seconds) * 1000, clockFrom: at, clockTo: held ? at + 0.02 : at + seconds, readings: held ? 0 : readings, held: held ? readings : 0, taps: all };
}

/** The minute, as an app whose sound is whole reports it. */
function minute(change: (phases: MeterPhase[]) => void = () => {}, guard: GuardStats = NO_GUARD): SoundRun {
  const fight = { effects: { peak: 1.1, rms: 0.08 }, handed: { peak: 0.9, rms: 0.06 }, gave: { peak: 0.82, rms: 0.07 } };
  const dry = { ...fight, ambience: { peak: 0.04, rms: 0.012 } };
  const wet = { ...fight, ambience: { peak: 0.11, rms: 0.034 } };
  const names = ["clear", ...SOUND_WEATHERS.map(([w]) => w), "roof", "paused", "resumed", "change", "second"];
  let at = 0;
  const phases = names.map((name) => {
    const seconds = name === "paused" || name === "change" ? 2 : 5;
    const p = phase(name, at, seconds, name === "paused" ? {} : RAINY.includes(name) ? wet : dry, name === "paused");
    at += seconds;
    return p;
  });
  change(phases);
  const report: MeterReport = { rate: 48000, state: "running", phases, guard };
  return { error: null, options: { oldRain: false }, report, stats: null, notes: [] };
}
const named = (phases: MeterPhase[], name: string): MeterPhase => phases.find((p) => p.name === name)!;
const NAN = { peak: 0, rms: 0, bad: 40000, badReadings: 30, firstBad: 12345 };

describe("the app's scripted minute of sound (desktop/sound-report.ts)", () => {
  test("--boot-sound's value is nothing or old-rain", () => {
    expect(soundOptions(null)).toEqual({ oldRain: false });
    expect(soundOptions("")).toEqual({ oldRain: false });
    expect(soundOptions("old-rain")).toEqual({ oldRain: true });
    expect(soundOptions("loud")).toBeNull();
    expect(soundOptions("old-rain,loud")).toBeNull();
  });

  test("plays every weather the game has but the clear it starts in, then the roof, the pause and the second match — through the debug API by the names it has", async () => {
    // Arrange: a page that answers what the script waits for, and remembers what it was asked to run.
    const ran: string[] = [];
    const kept = minute().report!;
    const page = (code: string): Promise<unknown> => {
      ran.push(code);
      if (code.startsWith("JSON.stringify(window.__scrim.ext.audio.meter().report())")) return Promise.resolve(JSON.stringify(kept));
      if (code.startsWith("JSON.stringify(window.__scrim.ext.audio.stats())")) return Promise.resolve(JSON.stringify({ cues: 7 }));
      // (Where the player was put: under the open sky, under a roof.)
      if (code.includes("s.teleport(")) return Promise.resolve({ x: 21.5, y: 9.5 });
      // The pause menu opens at its key, and closes at it.
      if (code === LAYER_SCRIPT) return Promise.resolve(ran.filter((c) => c === keyScript(OVERLAY_KEYS.pause)).length % 2 === 1 ? "pause" : "none");
      return Promise.resolve(true);
    };
    const waited: number[] = [];

    // Act
    const run = await soundReport(page, { oldRain: true }, () => false, (ms) => {
      waited.push(ms);
      return Promise.resolve();
    });

    // Assert: the phases, in order; a minute, about.
    const marks = ran.map((code) => /meter\(\)\.(?:mark|start)\("([\w-]+)"\)/.exec(code)?.[1]).filter((name) => name !== undefined);
    expect(marks).toEqual(["clear", "windy", "mist", "rain", "storm", "snow", "blizzard", "roof", "paused", "resumed", "change", "second"]);
    expect([...SOUND_WEATHERS.map(([w]) => w), "clear"].sort()).toEqual([...WEATHER_KINDS].sort());
    const seconds = waited.reduce((sum, ms) => sum + ms, 0) / 1000;
    expect(seconds).toBeGreaterThan(45);
    expect(seconds).toBeLessThan(75);
    expect(run).toMatchObject({ error: null, options: { oldRain: true }, report: { rate: 48000 }, stats: { cues: 7 } });
    expect(run.notes).toEqual(["the rain's texture has its first length (129600 frames at 48 kHz): the fault is played on purpose"]);
    // The fault is asked for before the meter starts; the meter is stopped at the end.
    expect(ran.findIndex((c) => c.includes("oldRain(true)"))).toBeLessThan(ran.findIndex((c) => c.includes('meter().start("clear")')));
    expect(ran.at(-1)).toContain("meter().stop()");
    // Every key the script held is let go before it ends.
    expect(ran.findLast((c) => c.includes("window.__scrim.hold("))).toBe("(window.__scrim.hold(null), true)");

    // The names the scripts use are the game's: the debug API's own, the tracks the game registers, the game's.
    const all = ran.join("\n");
    const [main, debug, audio, weather, game] = await Promise.all(["src/main.ts", "src/client/debug.ts", "src/client/systems/audio.ts", "src/client/systems/weather.ts", "src/client/game.ts"].map(source));
    expect(/window\.(__\w+) = createDebugApi\(/.exec(main!)?.[1]).toBe("__scrim");
    for (const helper of ["unlock", "stats", "meter", "oldRain"]) {
      expect(all).toContain(`window.__scrim.ext.audio.${helper}(`);
      expect(audio).toContain(`${helper}: (`);
    }
    expect(audio).toContain('registerDebug("audio", {');
    for (const helper of ["settle", "strike"]) {
      expect(all).toContain(`.${helper}(`);
      expect(weather).toContain(`${helper}: (`);
    }
    expect(all).toContain("window.__scrim.ext.session.play(");
    expect(main).toContain("play: (query: string");
    for (const method of ["hold(command) {", "teleport(x, y, id) {", "soldier(id = "]) expect(debug).toContain(method);
    for (const used of ["window.__scrim.hold(", "s.teleport(", "s.soldier()", "g.applySettings()", "window.__scrim.BUTTON.Fire"]) expect(all).toContain(used);
    expect(debug).toContain("BUTTON,");
    expect(game).toContain("applySettings(): void");
    // The player is put under the open sky before the first phase and in the second match, under a roof for the roof's.
    const moves = ran.flatMap((c, i) => (c.includes("s.teleport(") ? [i] : []));
    expect(moves).toHaveLength(3);
    expect(moves[0]!).toBeLessThan(ran.findIndex((c) => c.includes('meter().start("clear")')));
    // The pause: the menu's key between the "roof" and the "paused" marks, and again before "resumed".
    const keys = ran.flatMap((c, i) => (c === keyScript(OVERLAY_KEYS.pause) ? [i] : []));
    const at = (name: string): number => ran.findIndex((c) => c.includes(`mark("${name}")`));
    expect(keys).toHaveLength(2);
    expect([at("roof") < keys[0]!, keys[0]! < at("paused"), at("paused") < keys[1]!, keys[1]! < at("resumed")]).toEqual([true, true, true, true]);
    expect([at("blizzard") < moves[1]!, moves[1]! < at("roof"), at("change") < moves[2]!, moves[2]! < at("second")]).toEqual([true, true, true, true]);
    // The match is left inside the "change" phase: what the leaving and the making sound like is not the pause's.
    const left = ran.findIndex((c) => c.includes("ext.session.play("));
    expect([at("change") < left, left < at("second")]).toEqual([true, true]);
    // The second match is one the page can make: the sandbox, by the options an address has.
    expect(all).toContain(`window.__scrim.ext.session.play(${JSON.stringify(SECOND_MATCH)})`);
    expect([...new URLSearchParams(SECOND_MATCH).keys()].every((key) => (GAME_OPTIONS as readonly string[]).includes(key))).toBe(true);
  });

  test("a page from before the meter, one whose audio does not start, and one that goes away each end the run with why", async () => {
    const instant = (): Promise<void> => Promise.resolve();
    const old = await soundReport((code) => Promise.resolve(code.startsWith("typeof") ? false : true), { oldRain: false }, () => false, instant);
    expect(old).toMatchObject({ error: "the page has no sound meter (`__scrim.ext.audio.meter`): a build from before it", report: null });
    const locked = await soundReport((code) => Promise.resolve(code.includes('=== "running"') ? false : code.endsWith(".stats().state") ? "suspended" : true), { oldRain: false }, () => false, instant);
    expect(locked.error).toBe("the audio context did not start (it is suspended)");
    const still = await soundReport((code) => Promise.resolve(!code.includes(".ambience === true")), { oldRain: false }, () => false, instant);
    expect(still.error).toBe("the world's beds did not start: no frame found the audio running");
    let reads = 0;
    const gone = await soundReport(
      () => Promise.resolve(true),
      { oldRain: false },
      () => ++reads > 4,
      instant,
    );
    expect(gone.error).toBe("the page went away");
  });
});

describe("a sound run, judged (desktop/sound-summary.ts)", () => {
  test("a whole minute has nothing wrong with it, and is printed a line a phase", () => {
    // Arrange
    const run = minute();

    // Act + Assert
    expect(soundProblems(run)).toEqual([]);
    const lines = soundLines(run);
    expect(lines).toHaveLength(13);
    expect(lines[4]).toContain("rain");
    expect(lines[4]).toContain("0.034 / 0.110");
    expect(lines[9]).toContain("held 100 readings, the clock moved 0.02 s");
    expect(guardLine(run.report!)).toBe("the guard never fired");
  });

  test("it fails on a sample that is no number, wherever it was carried — said once a tap, with where it began", () => {
    const run = minute((phases) => {
      named(phases, "rain").taps.ambience = { ...NAN };
      named(phases, "storm").taps.ambience = { ...NAN, firstBad: 20000 };
      named(phases, "storm").taps.gave = { ...NAN, firstBad: 20100 };
    });
    expect(soundProblems(run)).toEqual(['the ambience bus carried what is no number (12345 ms into the run), first in "rain"', 'what the master chain gave out carried what is no number (20100 ms into the run), first in "storm"']);
    expect(soundLines(run)[4]).toContain("NOT A NUMBER: ambience ×30");
  });

  test("it fails on a level out of all bounds, the guard's own: a filter feeding itself, cut before it gave out what is no number", () => {
    // Arrange: what the rain's first texture did in the app, with the guard to cut it (measured 2026-10-02).
    const run = minute((phases) => {
      named(phases, "rain").taps.ambience = { peak: 8.48e10, rms: 2.73e9, bad: 0, badReadings: 0, firstBad: -1 };
      named(phases, "rain").taps.handed = { peak: 2.08e10, rms: 9e8, bad: 0, badReadings: 0, firstBad: -1 };
      named(phases, "rain").taps.gave.peak = 0.965;
    });

    // Act + Assert
    expect(soundProblems(run)).toEqual(['the ambience bus carried a level out of all bounds (8.5e+10), first in "rain"', 'what the master chain was handed carried a level out of all bounds (2.1e+10), first in "rain"']);
    expect(soundLines(run)[4]).toContain("OUT OF ALL BOUNDS: ambience 8.5e+10, handed 2.1e+10");
    // The same minute, played with the fault on purpose and healed: the fault was heard.
    const first = { kind: "runaway" as const, where: "ambience" as const, seen: true, points: ["ambience" as const, "dry" as const], at: 18.02, handed: { peak: 1.77e10, bad: 0 }, gave: { peak: 0.963, bad: 0 } };
    expect(faultProblems({ ...run, report: { ...run.report!, guard: { restarts: 6, first, last: first, silenced: ["ambience"] } } })).toEqual([]);
  });

  test("the rain is heard under the open sky when the ambience is louder than in clear weather, and under a roof when it is there at all", () => {
    // Under a roof the rain drums no louder than the wind the roof keeps out (measured in the app: 0.011, clear 0.009).
    expect(soundProblems(minute((phases) => (named(phases, "roof").taps.ambience.rms = 0.011)))).toEqual([]);
    expect(soundProblems(minute((phases) => (named(phases, "resumed").taps.ambience.rms = 0.011)))).toEqual([]);
    expect(soundProblems(minute((phases) => (named(phases, "roof").taps.ambience.rms = 0.001)))).toEqual(['the rain was not heard on the ambience bus in "roof" (mean level 0.001; in clear weather 0.012)']);
    expect(soundProblems(minute((phases) => (named(phases, "storm").taps.ambience.rms = 0.014)))).toEqual(['the rain was not heard on the ambience bus in "storm" (mean level 0.014; in clear weather 0.012)']);
  });

  test("it fails on a level over full scale, on rain nobody hears, on a fight nobody hears, on a pause that did not hold", () => {
    expect(soundProblems(minute((phases) => (named(phases, "blizzard").taps.gave.peak = 1.04)))).toEqual(['the output went over full scale: 1.040 in "blizzard"']);
    // The clipper's shoulder, just under full scale, is what the chain is for.
    expect(soundProblems(minute((phases) => (named(phases, "blizzard").taps.gave.peak = 0.989)))).toEqual([]);
    expect(soundProblems(minute((phases) => (named(phases, "second").taps.ambience.rms = 0.013)))).toEqual(['the rain was not heard on the ambience bus in "second" (mean level 0.013; in clear weather 0.012)']);
    // (What the app's clean minute measured: rain at 1.55 times clear weather's level.)
    expect(soundProblems(minute((phases) => ((named(phases, "clear").taps.ambience.rms = 0.011), (named(phases, "rain").taps.ambience.rms = 0.017))))).toEqual([]);
    expect(soundProblems(minute((phases) => phases.forEach((p) => (p.taps.effects = quiet()))))).toEqual(["nothing was heard on the effects' bus: no fight"]);
    const played = minute((phases) => Object.assign(named(phases, "paused"), { held: 0, readings: 100, clockTo: named(phases, "paused").clockFrom + 2 }));
    expect(soundProblems(played)).toEqual(["the pause did not hold the world's sound (its clock moved 2.00 s, 0 readings held)"]);
    const stuck = minute((phases) => (named(phases, "resumed").clockTo = named(phases, "resumed").clockFrom + 0.1));
    expect(soundProblems(stuck)).toEqual(["the sound did not go on after the pause (its clock moved 0.10 s)"]);
  });

  test("it fails when the guard fired, saying for what; on a minute cut short; on a run that posted nothing", () => {
    const fired: GuardStats = { restarts: 2, first: { kind: "runaway", where: "effects", seen: true, points: ["effects", "shelf", "dry"], at: 31.25, handed: { peak: 5e9, bad: 0 }, gave: { peak: 0.99, bad: 0 } }, last: null, silenced: [] };
    expect(soundProblems(minute(() => {}, fired))).toEqual(["the guard restarted the sound 2 times: first for a level out of all bounds on the effects bus, 31.3 s into the audio's clock (the chain was handed peak 5.0e+9)"]);
    const short = minute((phases) => phases.splice(phases.length - 1, 1));
    expect(soundProblems({ ...short, error: "the second match did not start" })).toEqual(["the second match did not start", 'the minute has no "second" phase']);
    expect(soundProblems({ error: "the audio context did not start (it is suspended)", options: { oldRain: false }, report: null, stats: null, notes: [] })).toEqual(["the audio context did not start (it is suspended)"]);
    expect(soundProblems({ error: null, options: { oldRain: false }, report: null, stats: null, notes: [] })).toEqual(["the page posted no meter report"]);
  });

  test("a run that plays the fault on purpose is good when the fault was heard in the rain, the guard named the ambience, and the sound came back", () => {
    // Arrange: the rain's fault three times, each cut by the guard at its next look; the ambience left out after.
    const guard: GuardStats = {
      restarts: 3,
      first: { kind: "not a number", where: "ambience", seen: true, points: ["ambience", "dry"], at: 15.5, handed: { peak: 0.2, bad: 512 }, gave: { peak: 0, bad: 512 } },
      last: null,
      silenced: ["ambience"],
    };
    const healed = minute((phases) => {
      named(phases, "rain").taps.ambience = { ...NAN, badReadings: 40 };
      named(phases, "rain").taps.gave = { peak: 0.8, rms: 0.05, bad: 9000, badReadings: 18, firstBad: 16000 };
      named(phases, "storm").taps.gave = { peak: 0.8, rms: 0.05, bad: 4000, badReadings: 9, firstBad: 21000 };
    }, guard);

    // Act + Assert
    expect(faultProblems(healed)).toEqual([]);
    // (The same run is no clean one.)
    expect(soundProblems(healed).length).toBeGreaterThan(2);
    expect(guardLine(healed.report!)).toBe("the guard restarted the sound 3 times: first for a sample that is no number on the ambience bus, 15.5 s into the audio's clock (the chain was handed peak 0.200, 512 samples no number); left out of the mix: ambience");
  });

  test("…and bad when nothing was heard of it, when the guard slept, when it named another bus, when the chain stayed silent", () => {
    const first = { kind: "not a number" as const, where: "ambience" as const, seen: true, points: [], at: 15.5, handed: { peak: 0, bad: 512 }, gave: { peak: 0, bad: 512 } };
    expect(faultProblems(minute())).toEqual(["the meter heard no fault: nothing carried what is no number, or a level out of all bounds", "the guard did not fire"]);
    // No guard: from the fault on, every reading of the chain's output is no number.
    const dead = minute((phases) => {
      for (const p of phases.slice(phases.indexOf(named(phases, "rain")))) if (p.readings > 0) p.taps.gave = { peak: 0, rms: 0, bad: 99999, badReadings: p.readings, firstBad: 15000 };
    });
    const wrong = faultProblems(dead);
    expect(wrong[0]).toBe("the guard did not fire");
    expect(wrong[1]).toStartWith('the chain was not healed: in "rain" 250 of 250 readings, "storm" 250 of 250 readings');
    expect(wrong[2]).toBe("no phase after the fault was heard whole: the sound did not come back");
    const elsewhere = minute((phases) => (named(phases, "rain").taps.gave = { peak: 0.8, rms: 0.05, bad: 900, badReadings: 4, firstBad: 15000 }), { restarts: 1, first: { ...first, where: "effects" }, last: null, silenced: [] });
    expect(faultProblems(elsewhere)).toEqual(["the guard named the effects bus, not the ambience"]);
    const early = minute((phases) => (named(phases, "mist").taps.handed = { ...NAN }), { restarts: 1, first, last: null, silenced: [] });
    expect(faultProblems(early)).toEqual(['the fault was first heard in "mist", where it does not rain']);
  });
});

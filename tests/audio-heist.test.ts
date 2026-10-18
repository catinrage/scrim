/**
 * Heist heard (docs/plan M14; audio/cues-heist.ts, synth-heist.ts, synth-stings.ts, siren.ts, night-bed.ts,
 * mode-loops.ts, work-sounds.ts). Nobody listens in a test, so each sound is checked for what it is made of, on a
 * fake audio context that remembers what it was asked (tests/audio-fake.ts): the cues an event makes and where they
 * sound; that every recipe starts sources, none before its time, all ended within its voice's time, at levels that
 * sit where they should; that the loops are built, follow, and stop.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { LAMPS_HEARD } from "../src/audio/cues-heist";
import { DUCK, ModeLoops } from "../src/audio/mode-loops";
import { MODE_SOUNDS, sirenLevel } from "../src/audio/mode-sounds";
import { FAR_SOUNDS, NightBed } from "../src/audio/night-bed";
import { playCue } from "../src/audio/recipes";
import { Siren, WIND_DOWN } from "../src/audio/siren";
import { emptyPlacement } from "../src/audio/spatial";
import { WorkSounds } from "../src/audio/work-sounds";
import { LOOT_SOUNDS, SAFE_SOUNDS, WORK_SOUNDS } from "../src/client/looks/heist/sounds";
import type { ClientContext } from "../src/client/system";
import { HEIST_SPOTS } from "../src/maps/heist-test";
import { mapById } from "../src/maps";
import { BUTTON } from "../src/sim/command";
import { LOOTS, SAFES } from "../src/sim/content";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { reportSight } from "../src/sim/heist/alarm";
import { CRACK_SAFE } from "../src/sim/heist/safe";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_PHASE, HEIST_SIDE } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { fakeCore, summary, type FakeNode } from "./audio-fake";
import { cmd, runTicks } from "./sim-fixtures";

const ME = 1;
const GUARD = 2;

/** A world the cues ask: the local thief at (5, 5), a guard at (15, 5); `over` adds what a test needs. */
function world(over: Partial<CueWorld> = {}): CueWorld {
  return {
    localId: ME,
    floorSurface: () => "stone",
    soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : id === GUARD ? { x: 15, y: 5 } : null),
    dummyAt: () => null,
    random: () => 0,
    ...over,
  };
}

function cues(e: SimEvent, w = world()): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, w, out);
  return out;
}

const heist = (what: string, patch: Partial<SimEventMap["heist"]> = {}): SimEvent => ({ type: "heist", what, phase: "stealth", by: -1, target: -1, entityId: -1, x: 12, y: 6, value: 0, note: "", ...patch });
const alert = (level: number, was: number, patch: Partial<SimEventMap["alert"]> = {}): SimEvent => ({ type: "alert", soldierId: GUARD, level, was, x: 9, y: 5, why: "noise", target: -1, ...patch });
const brief = (list: Cue[]): [CueName, string][] => list.map((c) => [c.name, c.variant]);

describe("heist heard: its events as cues", () => {
  test("the alarm raised is a sharp sting in the head; its clock run out, two soft notes; nothing else of a phase", () => {
    const raised = cues(heist("phase", { phase: HEIST_PHASE.Alarm, by: GUARD, target: ME, note: "stealth" }));
    expect(brief(raised)).toEqual([["sting", "alarm"]]);
    expect(raised[0]).toMatchObject({ positional: false, local: true });
    expect(brief(cues(heist("phase", { phase: HEIST_PHASE.Caution, note: "alarm" })))).toEqual([["sting", "caution"]]);
    expect(cues(heist("phase", { phase: HEIST_PHASE.Stealth }))).toEqual([]);
    // What the guards' brain reports makes no sound of its own: the guard's `alert` does.
    expect(cues(heist("sighted", { by: GUARD, target: ME }))).toEqual([]);
    expect(cues(heist("suspicious", { by: GUARD, note: "noise" }))).toEqual([]);
  });

  test("a safe gives: its bolts where it stands, echoing in its room, then its door; a safe without a sound look is silent", () => {
    const id = SAFES.all[0]!.id;
    const opened = cues(heist("safe", { by: ME, entityId: 30, note: id }));
    expect(brief(opened)).toEqual([["safe", "bolts"], ["safe", "door"]]);
    expect(opened[0]).toMatchObject({ x: 12, y: 6, echo: true, local: true, delay: 0 });
    expect(opened[1]!.delay).toBe(SAFE_SOUNDS[id]!.door);
    expect(opened[1]!.echo).toBe(false);
    expect(cues(heist("safe", { by: ME, note: "test-strongbox" }))).toEqual([]);
    for (const d of SAFES.all) expect(SAFE_SOUNDS[d.id]).toBeDefined();
  });

  test("the loot: heaved up, put down on that floor (what it is, the thing says), jangling on a running back", () => {
    const id = LOOTS.all[0]!.id;
    expect(cues(heist("loot", { by: ME, entityId: 31, note: id, value: 1 }))[0]).toMatchObject({ name: "loot", variant: "take", local: true });
    const w = world({ defOf: (e) => (e === 31 ? id : null) });
    expect(cues(heist("lootDropped", { by: ME, entityId: 31, note: "dropped" }), w)[0]).toMatchObject({ name: "loot", variant: "drop", surface: "stone" });
    // A thing gone, or one without a sound look, drops silently.
    expect(cues(heist("lootDropped", { by: ME, entityId: 99, note: "gone" }), w)).toEqual([]);
    expect(cues(heist("lootDropped", { by: ME, entityId: 31, note: "dropped" }))).toEqual([]);
    const jangle = cues({ type: "noise", x: 6, y: 5, z: 0, reach: 14.4, by: ME, source: id, sourceId: 31 });
    expect(brief(jangle)).toEqual([["loot", "jangle"]]);
    expect(jangle[0]!.gain).toBe(LOOT_SOUNDS[id]!.jangle);
    // A noise maker is still its own rattle; a door's or a switch's noise says nothing here (their own events do).
    expect(brief(cues({ type: "noise", x: 6, y: 5, z: 0, reach: 12, by: ME, source: "noise-maker", sourceId: 41 }))).toEqual([["rattle", ""]]);
    expect(cues({ type: "noise", x: 6, y: 5, z: 0, reach: 6, by: ME, source: "wooden-door", sourceId: 42 })).toEqual([]);
    for (const d of LOOTS.all) expect(LOOT_SOUNDS[d.id]).toBeDefined();
  });

  test("the cuffs: the first bracelet as the guard starts, the second and the lock as he is caught", () => {
    expect(cues(heist("cuffing", { by: GUARD, target: ME, note: "cuffs" }))[0]).toMatchObject({ name: "cuffs", variant: "ratchet", x: 12, y: 6, local: true });
    expect(cues(heist("caught", { by: GUARD, target: 9, note: "cuffs" }))[0]).toMatchObject({ name: "cuffs", variant: "lock", local: false });
    expect(cues(heist("freed", { by: 9, target: ME, note: "cuffs" }))[0]).toMatchObject({ name: "cuffs", variant: "release", x: 12, y: 6, local: true });
  });

  test("the end is heard from the local player's side: a thief's win is a guard's loss", () => {
    const asGuard = world({ teamOf: () => HEIST_SIDE.Guards });
    const asThief = world({ teamOf: () => HEIST_SIDE.Thieves });
    expect(brief(cues(heist("won", { by: ME, value: 3 })))).toEqual([["sting", "win"]]);
    expect(brief(cues(heist("won", { by: ME }), asThief))).toEqual([["sting", "win"]]);
    expect(brief(cues(heist("won", { by: 9 }), asGuard))).toEqual([["sting", "lose"]]);
    expect(brief(cues(heist("lost", { by: GUARD, target: ME }), asThief))).toEqual([["sting", "lose"]]);
    expect(brief(cues(heist("lost", { by: GUARD, target: 9 }), asGuard))).toEqual([["sting", "win"]]);
  });
});

describe("a guard's alert heard", () => {
  test("he has noticed something: his handset where he stands; the low sting only when it is the local player's to know", () => {
    // A noise heard by a guard out of sight: his handset (a sound in the world), no sting.
    const unseen = cues(alert(1, 0));
    expect(brief(unseen)).toEqual([["radio", "query"]]);
    expect(unseen[0]).toMatchObject({ x: 15, y: 5, positional: true, source: GUARD });
    // The same guard in the local eye's sight: the sting too, in the head.
    const seen = cues(alert(1, 0), world({ seesSoldier: (id) => id === GUARD }));
    expect(brief(seen)).toEqual([["radio", "query"], ["suspicion", "noise"]]);
    expect(seen[1]).toMatchObject({ positional: false, local: true });
    // Out of sight, but it is the local thief he has half seen: the sting too.
    expect(brief(cues(alert(1, 0, { why: "glimpse", target: ME })))).toEqual([["radio", "query"], ["suspicion", "glimpse"]]);
    // Someone else he glimpsed, out of the local eye's sight: none.
    expect(brief(cues(alert(1, 0, { why: "glimpse", target: 9 })))).toEqual([["radio", "query"]]);
  });

  test("alarmed, his handset is hurried speech and the sting is the mode's; calm again, a double blip; wary after an alarm, nothing", () => {
    const sees = world({ seesSoldier: () => true });
    expect(brief(cues(alert(2, 1, { why: "sight", target: ME }), sees))).toEqual([["radio", "alarm"]]);
    expect(brief(cues(alert(0, 1, { why: "clear" }), sees))).toEqual([["radio", "clear"]]);
    expect(cues(alert(1, 2, { why: "clear" }), sees)).toEqual([]);
    // A guard who is gone says nothing.
    expect(cues(alert(1, 0, { soldierId: 77 }), sees)).toEqual([]);
  });

  test("two guards who notice the same noise make one sting, and their handsets do not pile up", () => {
    expect(CUE_INFO.suspicion.gap).toBeGreaterThan(0.3);
    expect(CUE_INFO.radio.gap).toBeGreaterThan(0);
    // The alarm's sting is never merged away: it has no gap, and a name of its own.
    expect(CUE_INFO.sting.gap).toBeUndefined();
  });
});

describe("lamps and power heard", () => {
  const lamps = [
    { x: 6, y: 5, z: 1.8, lit: false },
    { x: 30, y: 5, z: 1.8, lit: false },
    { x: 9, y: 5, z: 1.8, lit: false },
    { x: 20, y: 5, z: 1.8, lit: false },
    // One on the circuit that still burns (it was not what changed).
    { x: 5.5, y: 5, z: 1.8, lit: true },
  ];
  const w = world({ lampsOn: (circuit) => (circuit === "yard" ? lamps : []) });
  const lamp = (patch: Partial<SimEventMap["lamp"]> = {}): SimEvent => ({ type: "lamp", soldierId: ME, entityId: 70, def: "light-switch", on: false, circuit: "yard", count: 4, x: 15, y: 4, z: 1.25, ...patch });

  test("a switch thrown: its click, then its lamps ticking as they go dark — the nearest few to the ear", () => {
    const off = cues(lamp(), w);
    expect(off.map((c) => c.name)).toEqual(["switch", "lamp", "lamp", "lamp"]);
    expect(off.length - 1).toBe(LAMPS_HEARD);
    expect(off.slice(1).map((c) => [c.x, c.variant, c.z])).toEqual([[6, "off", 1.8], [9, "off", 1.8], [20, "off", 1.8]]);
    // Without a local soldier the nearest are the switch's.
    expect(cues(lamp(), { ...w, soldierAt: () => null }).slice(1).map((c) => c.x)).toEqual([20, 9, 6]);
    // A throw that changed no lamp (they were cut already) is only the click.
    expect(cues(lamp({ count: 0 }), w).map((c) => c.name)).toEqual(["switch"]);
  });

  test("a fuse box's lever: the breaker, the power winding down across the yard, the lamps; back on, they catch", () => {
    const cut = cues(lamp({ def: "fuse-box" }), w);
    expect(brief(cut).slice(0, 2)).toEqual([["switch", "breaker"], ["power", "down"]]);
    expect(cut[1]).toMatchObject({ x: 15, y: 4, echo: true, local: true });
    expect(CUE_INFO.power.reach.max).toBeGreaterThan(CUE_INFO.switch.reach.max * 3);
    const back = cues(lamp({ def: "fuse-box", on: true }), world({ lampsOn: () => lamps.map((l) => ({ ...l, lit: true })) }));
    expect(brief(back)).toEqual([["switch", "breaker"], ["power", "up"], ["lamp", "on"], ["lamp", "on"], ["lamp", "on"]]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What each sound is made of.

/** Play one cue in the head at `at` on a fresh fake engine: the sources it started. */
function sourcesOf(name: CueName, variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue(name, 0, 0, { variant, ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

/** Every new cue and its variants, with the loudest any one of its sources may peak. */
const SOUNDS: readonly (readonly [CueName, string, number])[] = [
  ["lock", "pick", 0.35],
  ["lock", "set", 0.35],
  ["lock", "tumbler", 0.4],
  ["safe", "bolts", 0.4],
  ["safe", "door", 0.3],
  ["loot", "take", 0.25],
  ["loot", "drop", 0.4],
  ["loot", "jangle", 0.16],
  ["cuffs", "ratchet", 0.35],
  ["cuffs", "lock", 0.55],
  ["lamp", "off", 0.45],
  ["lamp", "on", 0.25],
  ["power", "down", 0.35],
  ["power", "up", 0.35],
  ["radio", "query", 0.4],
  ["radio", "alarm", 0.4],
  ["radio", "clear", 0.25],
  ["suspicion", "noise", 0.2],
  ["sting", "alarm", 0.3],
  ["sting", "caution", 0.08],
  ["sting", "win", 0.2],
  ["sting", "lose", 0.22],
];

describe("heist's sounds on the engine", () => {
  test("every one starts sources at its time or after, ends them all within its voice's time, and peaks where it should", () => {
    for (const [name, variant, most] of SOUNDS) {
      const { sources, at } = sourcesOf(name, variant);
      const s = summary(sources);
      expect({ name, variant, some: s.count > 0 }).toEqual({ name, variant, some: true });
      expect({ name, variant, early: s.first < at - 1e-9 }).toEqual({ name, variant, early: false });
      // The engine lets a voice's nodes go when its time is up: nothing may still be sounding then.
      expect({ name, variant, late: s.last > at + CUE_INFO[name].dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ name, variant, late: false });
      expect({ name, variant, loud: s.loudest > most, peak: +s.loudest.toFixed(3) }).toMatchObject({ loud: false });
      expect(s.loudest).toBeGreaterThan(0.01);
    }
  });

  test("the night's sounds are small: a lock under a door's latch, a safe's bolts over its wheels, the stings under a kill's tick", () => {
    const loudest = (name: CueName, variant: string, fields: Partial<Cue> = {}): number => summary(sourcesOf(name, variant, fields).sources).loudest;
    expect(loudest("lock", "set")).toBeLessThanOrEqual(loudest("door", "unlock", { surface: "wood" }));
    expect(loudest("safe", "bolts")).toBeGreaterThan(loudest("lock", "tumbler"));
    expect(loudest("suspicion", "")).toBeLessThan(loudest("sting", "alarm"));
    expect(loudest("sting", "alarm")).toBeLessThan(loudest("hitMarker", "kill", { positional: false }) * 2);
    // A cue's own gain scales it.
    expect(loudest("loot", "take", { gain: 0.5 })).toBeCloseTo(loudest("loot", "take") * 0.5, 6);
  });

  test("a lock's clicks climb a little as the work nears its end", () => {
    const pitchOf = (amount: number): number => {
      let sum = 0;
      for (let i = 0; i < 40; i++) {
        const osc = sourcesOf("lock", "set", { amount }).sources.find((s) => s.kind === "oscillator")!;
        sum += osc.param("frequency").events.find((e) => e.kind === "set" && e.time >= 0)!.value;
      }
      return sum / 40;
    };
    expect(pitchOf(1)).toBeGreaterThan(pitchOf(0) * 1.08);
  });
});

describe("the alarm's siren", () => {
  const def = MODE_SOUNDS.heist!.siren!;

  test("it wails low and slowly, nothing piercing; it is quiet beside a shot, and heard across the yard", () => {
    const v = def.voice;
    expect(v.high).toBeLessThan(800);
    expect(v.low).toBeGreaterThan(300);
    expect(v.top).toBeLessThanOrEqual(2400);
    expect(v.wail).toBeGreaterThanOrEqual(3);
    // Rendered (tools/render-sounds heist-siren): 6 m from its horn about 10 dB over the night's ambience while
    // fresh, 6 dB settled; 30 m off through a wall, 3 dB under it.
    expect(v.gain).toBeLessThanOrEqual(0.35);
    expect(def.settled).toBeLessThanOrEqual(0.6);
    expect(def.reach.max).toBeGreaterThan(150);
  });

  test("it sits forward while the alarm is fresh and back as it wears on; no alarm, nothing", () => {
    expect(sirenLevel(def, -1)).toBe(0);
    expect(sirenLevel(def, 0)).toBe(1);
    expect(sirenLevel(def, def.fresh)).toBe(1);
    const mid = sirenLevel(def, def.fresh + def.ease / 2);
    expect(mid).toBeGreaterThan(def.settled);
    expect(mid).toBeLessThan(1);
    expect(sirenLevel(def, def.fresh + def.ease)).toBeCloseTo(def.settled, 9);
    expect(sirenLevel(def, 600)).toBeCloseTo(def.settled, 9);
  });

  test("built: two reeds wailing between its pitches and the horn's turning, silent until it is followed; stopped: every source ends", () => {
    const { core, ctx } = fakeCore();
    const mark = ctx.nodes.length;
    const siren = new Siren(core, def.voice, 2);
    const sources = ctx.sources(mark);
    expect(sources.map((s) => s.type).sort()).toEqual(["sawtooth", "sine", "sine", "triangle"]);
    expect(sources.every((s) => s.started === 2 && s.stopped === null)).toBe(true);
    const mid = (def.voice.low + def.voice.high) / 2;
    const reeds = sources.filter((s) => s.type !== "sine");
    for (const reed of reeds) {
      expect(reed.param("frequency").value).toBe(mid);
      // The wail's depth feeds its pitch: between low and high.
      const depth = reed.param("frequency").inputs[0]!;
      expect(mid - depth.param("gain").value).toBeCloseTo(def.voice.low, 9);
      expect(mid + depth.param("gain").value).toBeCloseTo(def.voice.high, 9);
    }
    // Its output starts shut.
    const out = ctx.nodes.slice(mark).find((n) => n.kind === "gain" && n.to.includes(core.sfx as unknown as FakeNode))!;
    expect(out.param("gain").value).toBe(0);
    const p = { ...emptyPlacement(), gain: 0.5, cutoff: 4000, pan: -0.3 };
    siren.follow(3, 0.8, p);
    expect(out.param("gain").target).toBeCloseTo(def.voice.gain * 0.8 * 0.5, 9);
    // Never louder than its voice says, however it is followed.
    siren.follow(3.1, 1, { ...p, gain: 1 });
    expect(out.param("gain").peak).toBeLessThanOrEqual(def.voice.gain + 1e-9);
    siren.stop(5);
    expect(out.param("gain").target).toBe(0);
    expect(sources.every((s) => s.stopped === 5 + WIND_DOWN)).toBe(true);
    // Winding down, its pitch falls away.
    for (const reed of reeds) expect(reed.param("frequency").target).toBeLessThan(def.voice.low);
    // Stopped, it follows nothing more; and its graph is let go when its sources end.
    const events = out.param("gain").events.length;
    siren.follow(6, 1, p);
    siren.stop(7);
    expect(out.param("gain").events.length).toBe(events);
    expect(out.disconnected).toBe(false);
    sources[0]!.fire("ended");
    expect(out.disconnected).toBe(true);
  });
});

describe("the night's bed", () => {
  const def = MODE_SOUNDS.heist!.bed!;

  test("a low hum whose partials beat slowly, the air breathing; both follow the level, and stop", () => {
    const { core, ctx } = fakeCore();
    const mark = ctx.nodes.length;
    const bed = new NightBed(core, def);
    bed.update(1, 0);
    expect(ctx.sources(mark)).toEqual([]);
    bed.start(1);
    expect(bed.active).toBe(true);
    const sources = ctx.sources(mark);
    // The hum's partials, the air's noise and its breath.
    expect(sources.length).toBe(def.hum.parts.length + 2);
    expect(sources.filter((s) => s.kind === "bufferSource").map((s) => s.loop)).toEqual([true]);
    const [a, b] = def.hum.parts;
    expect(Math.abs(a![1] - b![1])).toBeLessThan(1);
    expect(Math.max(...def.hum.parts.map((p) => p[1]))).toBeLessThan(def.hum.top);
    const beds = ctx.nodes.slice(mark).filter((n) => n.kind === "gain" && n.to.includes(core.ambience as unknown as FakeNode));
    expect(beds.length).toBe(2);
    expect(beds.every((g) => g.param("gain").value === 0)).toBe(true);
    bed.update(1, 1);
    expect(beds.map((g) => g.param("gain").target).sort()).toEqual([def.hum.gain, def.air.gain].sort());
    bed.update(0.5, 1.5);
    expect(beds.map((g) => g.param("gain").target).sort()).toEqual([def.hum.gain * 0.5, def.air.gain * 0.5].sort());
    // Quiet: under the wind's bed (0.1). Rendered (tools/render-sounds heist-night), the whole bed sits a decibel
    // under the night's own ambience.
    expect(def.hum.gain).toBeLessThanOrEqual(0.02);
    expect(def.air.gain).toBeLessThanOrEqual(0.07);
    bed.stop();
    expect(bed.active).toBe(false);
    expect(sources.every((s) => s.stopped !== null)).toBe(true);
    expect(beds.every((g) => g.param("gain").target === 0)).toBe(true);
  });

  test("a far-off sound comes now and then while the bed is heard, each short and faint; none in daylight", () => {
    const { core, ctx } = fakeCore();
    const bed = new NightBed(core, def);
    bed.start(0);
    const mark = ctx.nodes.length;
    // Half a minute of night, a frame at a time.
    for (let t = 0; t < 120; t += 0.1) bed.update(1, t);
    const far = ctx.sources(mark);
    expect(far.length).toBeGreaterThan(0);
    const calls = new Set(far.map((s) => s.started));
    // No more often than its least gap allows.
    expect(calls.size).toBeLessThanOrEqual(Math.ceil(120 / def.far.every[0]) * 3 + 3);
    for (const s of far) expect(s.stopped! - s.started!).toBeLessThan(3);
    expect(def.far.gain).toBeLessThanOrEqual(0.05);
    expect(FAR_SOUNDS.length).toBeGreaterThanOrEqual(3);
    // By day (the bed's level at nothing) none is scheduled.
    const day = fakeCore();
    const quiet = new NightBed(day.core, def);
    quiet.start(0);
    const dayMark = day.ctx.nodes.length;
    for (let t = 0; t < 120; t += 0.1) quiet.update(0, t);
    expect(day.ctx.sources(dayMark)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The loops in a game.

const MAP = parseMap(mapById("test-heist"));
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function heistGame(options: { alarmTime?: number } = {}): { sim: Sim; thief: Soldier; guard: Soldier; game: ClientContext } {
  // (The guard stands at his post — `guardsAi` 0: the mode's loops are asked, by reports made by hand, not his brain.)
  const sim = new Sim(MAP, { seed: 4, mode: "heist", modeOptions: { alarmTime: options.alarmTime ?? 20, guardsAi: 0 } });
  const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves });
  const guard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
  runTicks(sim, 1);
  const game = { sim, localId: thief.id, settings: { timeOfDay: 1 }, paused: false } as unknown as ClientContext;
  return { sim, thief, guard, game };
}

describe("the mode's loops in a heist", () => {
  const open = (): boolean => false;

  test("at night its bed is up; the alarm raised, the siren sounds from the safe and steps back under what is heard; the alarm over, it winds down", () => {
    const { sim, thief, guard, game } = heistGame();
    const { core, ctx } = fakeCore();
    const loops = new ModeLoops(core);
    const at = { x: thief.x, y: thief.y };
    loops.follow(game, at.x, at.y, 26, open, 0.016, false);
    const bed = ctx.sources().length;
    expect(bed).toBeGreaterThan(0);
    expect(loops.sounding).toBe(false);
    // A sound heard with no alarm up pushes nothing back.
    loops.heard(1);
    expect(loops.duck).toBe(0);

    reportSight(sim, guard.id, thief.id);
    expect(heistOf(sim.state)!.phase).toBe(HEIST_PHASE.Alarm);
    const mark = ctx.nodes.length;
    loops.follow(game, at.x, at.y, 26, open, 0.016, false);
    expect(loops.sounding).toBe(true);
    expect(ctx.sources(mark).length).toBe(4);
    const out = ctx.nodes.slice(mark).find((n) => n.kind === "gain" && n.to.includes(core.sfx as unknown as FakeNode))!;
    const fresh = out.param("gain").target;
    expect(fresh).toBeGreaterThan(0);
    // Heard from the safe's room, the far side of the depot: well under its level at the horn.
    expect(fresh).toBeLessThan(MODE_SOUNDS.heist!.siren!.voice.gain * 0.5);
    // Nearer the safe it is louder; behind a wall, quieter and darker.
    loops.follow(game, HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y, 26, open, 0.016, false);
    const near = out.param("gain").target;
    expect(near).toBeGreaterThan(fresh * 2);
    loops.follow(game, HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y, 26, () => true, 0.016, false);
    expect(out.param("gain").target).toBeLessThan(near * 0.5);

    // A door's latch at the ear: the siren steps back, and comes forward again in under two seconds.
    loops.follow(game, HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y, 26, open, 0.016, false);
    loops.heard(0.8);
    expect(loops.duck).toBe(1);
    loops.follow(game, HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y, 26, open, 0.016, false);
    expect(out.param("gain").target).toBeLessThan(near * (1 - DUCK.most * 0.9));
    for (let i = 0; i < 120; i++) loops.follow(game, HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y, 26, open, 0.016, false);
    expect(loops.duck).toBeLessThan(0.02);
    expect(out.param("gain").target).toBeGreaterThan(near * 0.97);

    // The clock runs out: caution — the siren winds down, the bed goes on.
    runTicks(sim, ticks(21));
    expect(heistOf(sim.state)!.phase).toBe(HEIST_PHASE.Caution);
    loops.follow(game, at.x, at.y, 26, open, 0.016, false);
    expect(loops.sounding).toBe(false);
    expect(ctx.sources(mark).every((s) => s.stopped !== null)).toBe(true);
    expect(ctx.sources().slice(0, bed).every((s) => s.stopped === null)).toBe(true);
    loops.stopAll();
    expect(ctx.sources().slice(0, bed).every((s) => s.stopped !== null)).toBe(true);
  });

  test("the bed is the night's, quieter under a roof; another mode has neither bed nor siren", () => {
    const { game } = heistGame();
    const { core, ctx } = fakeCore();
    const loops = new ModeLoops(core);
    loops.follow(game, 3, 10, 26, open, 0.016, false);
    const beds = ctx.nodes.filter((n) => n.kind === "gain" && n.to.includes(core.ambience as unknown as FakeNode) && n.param("gain").events.length > 1);
    const outside = beds.map((g) => g.param("gain").target);
    loops.follow(game, 3, 10, 26, open, 0.016, true);
    beds.forEach((g, i) => expect(g.param("gain").target).toBeLessThan(outside[i]!));
    (game.settings as { timeOfDay: number }).timeOfDay = 12;
    loops.follow(game, 3, 10, 26, open, 0.016, false);
    beds.forEach((g) => expect(g.param("gain").target).toBe(0));

    const sandbox = new Sim(MAP, { seed: 4 });
    const other = fakeCore();
    const none = new ModeLoops(other.core);
    const mark = other.ctx.nodes.length;
    none.follow({ sim: sandbox, localId: -1, settings: { timeOfDay: 1 } } as unknown as ClientContext, 3, 10, 26, open, 0.016, false);
    expect(other.ctx.nodes.length).toBe(mark);
    expect(none.sounding).toBe(false);
  });

  test("a restart quiets the siren at once", () => {
    const { sim, thief, guard, game } = heistGame();
    const { core, ctx } = fakeCore();
    const loops = new ModeLoops(core);
    loops.follow(game, 3, 10, 26, open, 0.016, false);
    const mark = ctx.nodes.length;
    reportSight(sim, guard.id, thief.id);
    loops.follow(game, 3, 10, 26, open, 0.016, false);
    expect(loops.sounding).toBe(true);
    loops.quiet();
    expect(loops.sounding).toBe(false);
    expect(ctx.sources(mark).length).toBe(4);
    expect(ctx.sources(mark).every((s) => s.stopped !== null)).toBe(true);
    // The night's bed goes on through it.
    expect(ctx.sources().slice(0, -4).every((s) => s.stopped === null)).toBe(true);
  });
});

describe("hands heard at work on a lock", () => {
  test("a safe's lock: small ticks at uneven gaps, a wheel picked up at each fifth but the last; let go, the hands stop at once", () => {
    const { sim, thief } = heistGame();
    thief.x = HEIST_SPOTS.atSafe.x;
    thief.y = HEIST_SPOTS.atSafe.y;
    const work = new WorkSounds();
    const played: { variant: string; at: number; amount: number; local: boolean }[] = [];
    let now = 0;
    const play = (cue: Cue): void => void played.push({ variant: cue.variant, at: now, amount: cue.amount, local: cue.local });
    const frame = (buttons: number): void => {
      runTicks(sim, 1, () => new Map([[thief.id, cmd({ buttons })]]));
      now += TICK_DT;
      work.follow(sim.state.soldiers, thief.id, thief.x, thief.y, TICK_DT, play);
    };
    for (let i = 0; i < ticks(4); i++) frame(BUTTON.Use);
    expect(thief.busy?.what).toBe(CRACK_SAFE);
    const sound = WORK_SOUNDS[CRACK_SAFE]!;
    const steps = played.filter((p) => p.variant === sound.step);
    const rakes = played.filter((p) => p.variant === sound.rake);
    // Half the lock's eight seconds: two of its five wheels.
    expect(steps.map((p) => Math.round(p.amount * sound.steps))).toEqual([1, 2]);
    expect(rakes.length).toBeGreaterThanOrEqual(Math.floor(4 / sound.every[1]) - 2);
    expect(rakes.length).toBeLessThanOrEqual(Math.ceil(4 / sound.every[0]));
    expect(played.every((p) => p.local)).toBe(true);
    for (let i = 1; i < rakes.length; i++) expect(rakes[i]!.at - rakes[i - 1]!.at).toBeGreaterThanOrEqual(sound.every[0] - 1e-6);
    // Let go: not one more tick.
    const before = played.length;
    for (let i = 0; i < ticks(1.5); i++) frame(0);
    expect(thief.busy).toBeNull();
    expect(played.length).toBe(before);
    // Started again, it runs to the end: four wheels are heard, the fifth is the bolts' own sound.
    played.length = 0;
    for (let i = 0; i < ticks(8.2); i++) frame(BUTTON.Use);
    expect(played.filter((p) => p.variant === sound.step).length).toBe(sound.steps - 1);
  });

  test("hands out of earshot are not heard; every channel that has a sound names variants the lock's recipe knows", () => {
    const { sim, thief } = heistGame();
    thief.x = HEIST_SPOTS.atSafe.x;
    thief.y = HEIST_SPOTS.atSafe.y;
    const work = new WorkSounds();
    const played: Cue[] = [];
    for (let i = 0; i < ticks(2); i++) {
      runTicks(sim, 1, () => new Map([[thief.id, cmd({ buttons: BUTTON.Use })]]));
      work.follow(sim.state.soldiers, -1, 3, 11, TICK_DT, (c) => void played.push(c));
    }
    expect(thief.busy).not.toBeNull();
    expect(played).toEqual([]);
    for (const sound of Object.values(WORK_SOUNDS)) {
      expect(["pick", "set", "tumbler"]).toContain(sound.rake);
      expect(["pick", "set", "tumbler"]).toContain(sound.step);
      expect(sound.steps).toBeGreaterThan(1);
      expect(sound.every[1]).toBeGreaterThan(sound.every[0]);
    }
  });
});

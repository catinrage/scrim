/**
 * Nightfall heard (audio/cues-nightfall.ts, synth-nightfall.ts, breath-sounds.ts, mode-sound-nightfall.ts). Nobody
 * listens in a test: each sound is checked for what it is made of on a fake audio context (tests/audio-fake.ts) — the
 * cues an event makes and where they sound; that every recipe starts sources at its time, ends them within its voice's
 * time, at levels where they should sit; that the Hollow breathe only close by; that the dread thickens toward
 * midnight and thins toward dawn.
 */
import { describe, expect, test } from "bun:test";
import { BREATHERS, BreathSounds } from "../src/audio/breath-sounds";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { DREAD, NIGHTFALL_SOUND, nightDread } from "../src/audio/mode-sound-nightfall";
import { ModeLoops } from "../src/audio/mode-loops";
import { MODE_SOUNDS } from "../src/audio/mode-sounds";
import { NightBed } from "../src/audio/night-bed";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { NIGHT_FAR_SOUNDS } from "../src/audio/synth-nightfall";
import type { ClientContext } from "../src/client/system";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { ruleOf } from "../src/sim/interest/event-classes";
import type { KnownSoldier } from "../src/sim/known";
import { NIGHTFALL_SIDE, TURN_HOW } from "../src/sim/nightfall/types";
import { fakeCore, summary, type FakeNode } from "./audio-fake";
import { night, nightSim } from "./nightfall-fixtures";

const ME = 1;
const ADA = 2;

/** A world the cues ask: the local player at (5, 5) on side `team`, Ada at (15, 5). */
function world(team: number = NIGHTFALL_SIDE.Survivors, over: Partial<CueWorld> = {}): CueWorld {
  return {
    localId: ME,
    floorSurface: () => "stone",
    soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : id === ADA ? { x: 15, y: 5 } : null),
    dummyAt: () => null,
    random: () => 0,
    teamOf: (id) => (id === ME ? team : NIGHTFALL_SIDE.Hollow),
    ...over,
  };
}

const news = (what: string, f: Partial<SimEventMap["nightfall"]> = {}): SimEvent => ({ type: "nightfall", what, soldierId: -1, by: -1, value: 0, note: "", ...f }) as SimEvent;
const rise = (soldierId: number, how: string): SimEvent => ({ type: "rise", soldierId, x: 20, y: 8, angle: 0, how }) as SimEvent;

function cuesOf(e: SimEvent, w: CueWorld = world()): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, w, out);
  return out;
}

const said = (cues: readonly Cue[]): string[] => cues.map((c) => `${c.name}:${c.variant}`);

describe("the night's news heard: stings in the head", () => {
  test("someone turning stings; the local player turning has its own; the wake's first turnings are the wake's sting; one coming in Hollow, none", () => {
    expect(said(cuesOf(news("turned", { soldierId: ADA, note: TURN_HOW.Risen, by: 3 })))).toEqual(["dread:turn"]);
    expect(said(cuesOf(news("turned", { soldierId: ADA, note: TURN_HOW.Wake })))).toEqual([]);
    expect(said(cuesOf(news("turned", { soldierId: ME, note: TURN_HOW.Wake })))).toEqual(["dread:turned"]);
    expect(said(cuesOf(news("turned", { soldierId: ME, note: TURN_HOW.Risen })))).toEqual(["dread:turned"]);
    expect(said(cuesOf(news("turned", { soldierId: ADA, note: TURN_HOW.Joined })))).toEqual([]);
    // Every sting is in the head, the local player's own voice: it says nothing of where.
    for (const c of cuesOf(news("turned", { soldierId: ADA, note: TURN_HOW.Risen }))) expect([c.positional, c.local]).toEqual([false, true]);
  });

  test("the wake stings the survivors (the turned have heard theirs); dawn, nobody left and another night each have theirs", () => {
    expect(said(cuesOf(news("wake", { value: 1 })))).toEqual(["dread:wake"]);
    expect(said(cuesOf(news("wake", { value: 1 }), world(NIGHTFALL_SIDE.Hollow)))).toEqual([]);
    expect(said(cuesOf(news("dawn", { value: 3 })))).toEqual(["dread:dawn"]);
    expect(said(cuesOf(news("fallen")))).toEqual(["dread:fallen"]);
    expect(said(cuesOf(news("night", { value: 2 })))).toEqual(["dread:night"]);
    expect(said(cuesOf(news("something else")))).toEqual([]);
  });
});

describe("a body rising Hollow, heard", () => {
  test("its shriek where it stands, echoing, round the head; one turning where it stood gasps first; heard as far as the sim sends it", () => {
    const [c] = cuesOf(rise(ADA, TURN_HOW.Risen));
    expect(c).toMatchObject({ name: "hollow", variant: "shriek", x: 20, y: 8, positional: true, echo: true, local: false, source: ADA });
    expect(said(cuesOf(rise(ADA, TURN_HOW.Wake)))).toEqual(["hollow:wake"]);
    // The local player's own: its voice, nothing steals it (and centred: `around` is for somebody else's).
    expect(cuesOf(rise(ME, TURN_HOW.Risen))[0]!.local).toBe(true);
    expect(CUE_INFO.hollow.around).toBe(true);
    expect(CUE_INFO.hollow.reach.max).toBe(ruleOf("rise").sound as number);
    expect(CUE_INFO.dread.kind).toBe("ui");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// What each sound is made of.

function sourcesOf(name: CueName, variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue(name, 0, 0, { variant, ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

/** Every cue and variant, with the loudest any one of its sources may peak. */
const SOUNDS: readonly (readonly [CueName, string, number])[] = [
  ["hollow", "shriek", 0.3],
  ["hollow", "wake", 0.3],
  ["hollow", "breath", 0.2],
  ["dread", "wake", 0.3],
  ["dread", "turn", 0.22],
  ["dread", "turned", 0.3],
  ["dread", "dawn", 0.1],
  ["dread", "fallen", 0.3],
  ["dread", "night", 0.16],
];

describe("Nightfall's sounds on the engine", () => {
  test("every one starts sources at its time or after, ends them all within its voice's time, and peaks where it should", () => {
    for (let round = 0; round < 6; round++)
      for (const [name, variant, most] of SOUNDS) {
        const { sources, at } = sourcesOf(name, variant);
        const s = summary(sources);
        expect({ name, variant, some: s.count > 0 }).toEqual({ name, variant, some: true });
        expect({ name, variant, early: s.first < at - 1e-9 }).toEqual({ name, variant, early: false });
        expect({ name, variant, late: s.last > at + CUE_INFO[name].dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ name, variant, late: false });
        expect({ name, variant, loud: s.loudest > most, peak: +s.loudest.toFixed(3) }).toMatchObject({ loud: false });
        expect(s.loudest).toBeGreaterThan(0.005);
      }
  });

  test("a breath is quieter than a shriek; the stings sit under a kill's tick", () => {
    const sum = (name: CueName, variant: string, fields: Partial<Cue> = {}): number => summary(sourcesOf(name, variant, fields).sources).sum;
    expect(sum("hollow", "breath")).toBeLessThan(sum("hollow", "shriek") * 0.4);
    const tick = summary(sourcesOf("hitMarker", "kill", { positional: false }).sources).loudest;
    for (const v of ["wake", "turn", "turned", "dawn", "fallen", "night"]) expect({ v, under: summary(sourcesOf("dread", v).sources).loudest < tick * 2.5 }).toEqual({ v, under: true });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The Hollow's breath.

const body = (id: number, x: number, y: number, actor: string, alive = true): KnownSoldier => ({ id, x, y, actor, alive }) as unknown as KnownSoldier;

describe("the Hollow breathing close by", () => {
  test("one in earshot breathes now and then, each on its own clock, round the head; one far off, a survivor, the dead and the listener's own body never", () => {
    const sounds = new BreathSounds();
    const played: Cue[] = [];
    const me = body(ME, 0, 0, "hollow");
    const near = body(7, 5, 0, "hollow");
    const soldiers = [me, near, body(8, 0, BREATHERS.hollow!.earshot + 1, "hollow"), body(9, 3, 0, "soldier"), body(10, 0, 4, "hollow", false)];
    const dt = 1 / 60;
    for (let t = 0; t < 30; t += dt) sounds.follow(soldiers, me, 0, 0, dt, (c) => played.push(c));
    expect(new Set(played.map((c) => c.source))).toEqual(new Set([7]));
    expect(played.every((c) => c.name === "hollow" && c.variant === "breath" && c.positional && !c.local)).toBe(true);
    // Every 2.6–4.2 s: in thirty seconds, seven to twelve breaths.
    expect(played.length).toBeGreaterThanOrEqual(Math.floor(30 / BREATHERS.hollow!.every[1]));
    expect(played.length).toBeLessThanOrEqual(Math.ceil(30 / BREATHERS.hollow!.every[0]) + 1);
    // Out of earshot it stops at once; back in, it breathes again.
    const before = played.length;
    const away = [me, { ...near, x: 40 } as KnownSoldier];
    for (let t = 0; t < 10; t += dt) sounds.follow(away, me, 0, 0, dt, (c) => played.push(c));
    expect(played.length).toBe(before);
    for (let t = 0; t < 10; t += dt) sounds.follow(soldiers, me, 0, 0, dt, (c) => played.push(c));
    expect(played.length).toBeGreaterThan(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The dread under everything.

describe("the dread bed", () => {
  test("it thickens from dusk to midnight and thins toward dawn; after a dawn it lifts, after the night takes them all it stays", () => {
    const sim = nightSim({ survivors: 2 });
    const st = night(sim);
    const at = (share: number): number => nightDread({ mode: sim.state.mode, time: st.startedAt + share * st.length });
    // Midnight: 19:30 to 05:30, four and a half hours in.
    const midnight = 4.5 / 10;
    expect(at(0)).toBeCloseTo(DREAD.dusk, 6);
    expect(at(midnight)).toBeCloseTo(1, 6);
    expect(at(midnight * 0.5)).toBeGreaterThan(at(0.05));
    expect(at(midnight * 0.5)).toBeLessThan(at(midnight * 0.9));
    expect(at(0.7)).toBeCloseTo(1, 6);
    expect(at(1)).toBeCloseTo(1 - DREAD.dawn, 6);
    st.result = "dawn";
    expect(at(1)).toBe(DREAD.over);
    st.result = "fallen";
    expect(at(1)).toBe(DREAD.taken);
    expect(nightDread({ mode: { id: "tdm", state: {} } as never, time: 0 })).toBe(0);
  });

  test("the mode's loops play it at the night's level times the dread; its far-off sounds are its own, short and faint", () => {
    expect(MODE_SOUNDS.nightfall).toBe(NIGHTFALL_SOUND);
    const sim = nightSim({ survivors: 2 });
    const st = night(sim);
    const { core, ctx } = fakeCore();
    const loops = new ModeLoops(core);
    const game = (share: number) => ({ sim: { state: { mode: sim.state.mode, time: st.startedAt + share * st.length } }, localId: -1, settings: { timeOfDay: 1 }, paused: false }) as unknown as ClientContext;
    loops.follow(game(0), 3, 10, 26, () => false, 0.016, false);
    const beds = ctx.nodes.filter((n) => n.kind === "gain" && n.to.includes(core.ambience as unknown as FakeNode) && n.param("gain").events.length > 1);
    expect(beds.length).toBe(2);
    const dusk = beds.map((g) => g.param("gain").target);
    loops.follow(game(0.45), 3, 10, 26, () => false, 0.016, false);
    beds.forEach((g, i) => expect(g.param("gain").target).toBeCloseTo(dusk[i]! / DREAD.dusk, 6));
    loops.stopAll();

    const bed = new NightBed(core, NIGHTFALL_SOUND.bed!);
    bed.start(0);
    const mark = ctx.nodes.length;
    for (let t = 0; t < 120; t += 0.1) bed.update(1, t);
    const far = ctx.sources(mark);
    expect(far.length).toBeGreaterThan(0);
    for (const s of far) expect(s.stopped! - s.started!).toBeLessThan(3.5);
    expect(NIGHT_FAR_SOUNDS.length).toBeGreaterThanOrEqual(3);
    expect(NIGHTFALL_SOUND.bed!.far.gain).toBeLessThanOrEqual(0.05);
    bed.stop();
  });
});

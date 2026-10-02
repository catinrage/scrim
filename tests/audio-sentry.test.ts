/**
 * The sentries heard (audio/cues-build.ts, synth-sentry.ts; their guns: the item looks' voices). Nobody listens in a
 * test: each sound is checked for what it is made of on a fake audio context (tests/audio-fake.ts) — the cues each
 * event makes and where they sound, and that every recipe starts sources at its time or after, ends them within its
 * voice's time and peaks where it should.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { lookOf } from "../src/client/looks";
import type { SimEvent } from "../src/sim/events";
import { fakeCore, summary, type FakeNode } from "./audio-fake";

const ME = 1;

function world(over: Partial<CueWorld> = {}): CueWorld {
  return { localId: ME, floorSurface: () => "sand", soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : null), dummyAt: () => null, random: () => 0, ...over };
}

function cues(e: SimEvent): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, world(), out);
  return out;
}

const said = (what: string, def = "sentry-turret", by = -1): SimEvent => ({ type: "building", entityId: 9, def, what, by, x: 12, y: 6, angle: 0, value: 1 });
const brief = (list: Cue[]): [CueName, string, number, number][] => list.map((c) => [c.name, c.variant, c.x, c.y]);

/** Play one `build` cue in the head at `at` on a fresh fake engine: the sources it started. */
function sourcesOf(variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue("build", 0, 0, { variant, surface: "metal", ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

describe("what a sentry's events sound as", () => {
  test("it makes a target out, runs dry, is restocked: each its own, at its head, where it stands", () => {
    expect(brief(cues(said("alert")))).toEqual([["build", "sentry-alert", 12, 6]]);
    expect(brief(cues(said("empty")))).toEqual([["build", "sentry-empty", 12, 6]]);
    expect(brief(cues(said("loaded")))).toEqual([["build", "sentry-loaded", 12, 6]]);
    const [alert] = cues(said("alert"));
    expect([alert!.z, alert!.positional, alert!.surface]).toEqual([1.1, true, "metal"]);
  });

  test("a module fitted is the wrench's work: a ratchet and a knock, heard by its fitter as its own", () => {
    const [mine] = cues(said("fitted", "sentry-turret", ME));
    const [theirs] = cues(said("fitted", "sentry-turret", 7));
    expect([mine!.name, mine!.variant, mine!.local, theirs!.local]).toEqual(["build", "fitted", true, false]);
  });

  test("its gun's round sounds where its muzzle is, in its gun's own voice — not in its owner's hands", () => {
    const shot: SimEvent = { type: "shot", soldierId: ME, weapon: "sentry-gun", x: 30, y: 9, z: 1.12, angle: 0, burst: 0, mag: 100, tracer: true, spread: 0.01, mountId: 9 };
    const [c] = cues(shot);
    expect([c!.name, c!.x, c!.y, c!.z, c!.weapon, c!.echo]).toEqual(["shot", 30, 9, 1.12, "sentry-gun", true]);
    expect(lookOf("sentry-gun")!.sound.shot).toBeDefined();
  });
});

describe("what each sound is made of", () => {
  /** Every variant, with the loudest any one of its sources may peak. */
  const SOUNDS: readonly (readonly [string, number])[] = [
    ["sentry-alert", 0.25],
    ["sentry-empty", 0.45],
    ["sentry-loaded", 0.45],
    ["fitted", 0.5],
  ];

  test("every one starts sources at its time or after, ends them all within its voice's time, and peaks where it should", () => {
    for (const [variant, most] of SOUNDS) {
      const { sources, at } = sourcesOf(variant);
      const s = summary(sources);
      expect({ variant, some: s.count > 0 }).toEqual({ variant, some: true });
      expect({ variant, early: s.first < at - 1e-9 }).toEqual({ variant, early: false });
      expect({ variant, late: s.last > at + CUE_INFO.build.dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ late: false });
      expect({ variant, loud: s.loudest > most, peak: +s.loudest.toFixed(3) }).toMatchObject({ loud: false });
      expect(s.loudest).toBeGreaterThan(0.01);
    }
  });

  test("an alert is a small sound beside its empty tray's clack; a cue's own gain scales each", () => {
    const loudest = (variant: string, fields: Partial<Cue> = {}): number => summary(sourcesOf(variant, fields).sources).loudest;
    expect(loudest("sentry-alert")).toBeLessThan(loudest("sentry-empty"));
    expect(loudest("sentry-loaded", { gain: 0.5 })).toBeCloseTo(loudest("sentry-loaded") * 0.5, 6);
  });
});

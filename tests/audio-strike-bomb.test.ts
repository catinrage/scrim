/**
 * The bomb heard (docs/plan M6.4; audio/cues-strike.ts, synth-strike.ts, work-sounds.ts): each beep of the fuse is the
 * sim's `noise`, placed where the bomb is and pitched by how far the fuse has run; the hands at work on it — the tape of
 * a plant, the cutters of a defuse — are followed by the same service as a lock's; every recipe starts its sources
 * at its time and ends them within its voice's time, at the level it should peak.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { WorkSounds } from "../src/audio/work-sounds";
import { BOMB_SOUNDS, BOMB_WORK_SOUNDS } from "../src/client/looks/strike/sounds";
import { BOMBS } from "../src/sim/content";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { DEFUSE_BOMB, PLANT_BOMB } from "../src/sim/strike/bomb-types";
import type { KnownSoldier } from "../src/sim/known";
import { fakeCore, summary, type FakeNode } from "./audio-fake";
import { FUSE } from "./strike-bomb-fixtures";

const ME = 1;

function world(over: Partial<CueWorld> = {}): CueWorld {
  return { localId: ME, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0, ...over };
}

function cues(e: SimEvent, w = world()): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, w, out);
  return out;
}

const beep = (patch: Partial<SimEventMap["noise"]> = {}): SimEvent => ({ type: "noise", x: 30, y: 12, z: 0.2, reach: 16, by: 7, source: "c4", sourceId: 90, audible: 70, ...patch });

describe("the beeps", () => {
  test("a bomb's noise is a beep where the bomb lies, made to carry and echoing; nobody's own noise is a beep", () => {
    const [c, ...rest] = cues(beep());
    expect(rest).toEqual([]);
    expect(c).toMatchObject({ name: "bomb", variant: "beep", x: 30, y: 12, z: 0.2, echo: true, local: false, source: 7 });
    expect(cues(beep({ by: ME }))[0]!.local).toBe(true);
    // Any other noise source makes no beep.
    expect(cues(beep({ source: "no-such-thing" }))).toEqual([]);
    expect(BOMB_SOUNDS[BOMBS.all[0]!.id]).toBeDefined();
    expect(CUE_INFO.bomb.reach.max).toBeGreaterThanOrEqual(BOMBS.all[0]!.beep.audible);
  });

  test("how far the fuse has run is the beep's amount — the world says what is left of it: none to start, all at the end; unknown, half", () => {
    const left = (seconds: number | null) => cues(beep(), world({ fuseLeft: () => seconds }))[0]!.amount;
    expect(left(FUSE)).toBe(0);
    expect(left(FUSE / 2)).toBeCloseTo(0.5, 9);
    expect(left(0)).toBe(1);
    expect(left(null)).toBe(0.5);
    expect(cues(beep())[0]!.amount).toBe(0.5);
  });

  test("the bomb's planting, defusing and blowing up are the sim's events: nothing here sounds them (the blast is the blast's)", () => {
    const bomb = (what: string): SimEvent => ({ type: "bomb", what, entityId: 90, by: 7, team: 0, x: 30, y: 12, note: "A" });
    for (const what of ["issued", "taken", "dropped", "planted", "defused", "exploded"]) expect(cues(bomb(what))).toEqual([]);
  });
});

describe("the hands at work on it", () => {
  const soldier = (busy: { what: string; total: number; left: number }): KnownSoldier =>
    ({ id: 3, alive: true, x: 10, y: 10, aim: 0, busy: { ...busy, ref: -1, item: "", hold: 0, speed: 0, hurt: false } }) as unknown as KnownSoldier;

  test("a plant: small tape sounds at uneven gaps, and a step as each of its quarters passes — a defuse: cutters, at wider gaps", () => {
    for (const [what, total, variant] of [[PLANT_BOMB, 3.2, "tape"], [DEFUSE_BOMB, 10, "snip"]] as const) {
      const sounds = new WorkSounds();
      const played: Cue[] = [];
      let left = total;
      for (let t = 0; t < total; t += 1 / 64) {
        left = total - t;
        sounds.follow([soldier({ what, total, left })], ME, 10, 10, 1 / 64, (c) => played.push(c));
      }
      expect(played.length).toBeGreaterThan(2);
      expect(played.every((c) => c.name === "bomb" && c.variant === variant)).toBe(true);
      // Heard where the hands are: a little ahead of the body.
      expect(played[0]!.x).toBeGreaterThan(10);
      expect(left).toBeLessThan(0.1);
    }
    expect(Object.keys(BOMB_WORK_SOUNDS).sort()).toEqual([DEFUSE_BOMB, PLANT_BOMB].sort());
  });
});

/** Play one cue in the head at `at` on a fresh fake engine: the sources it started. */
function sourcesOf(name: CueName, variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue(name, 0, 0, { variant, ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

describe("the bomb's sounds on the engine", () => {
  const SOUNDS: readonly (readonly [string, Partial<Cue>, number])[] = [
    ["beep", { amount: 0 }, 0.5],
    ["beep", { amount: 1 }, 0.5],
    ["tape", {}, 0.2],
    ["snip", {}, 0.4],
  ];

  test("every one starts sources at its time or after, ends them within its voice's time, and peaks where it should", () => {
    for (const [variant, fields, most] of SOUNDS) {
      const { sources, at } = sourcesOf("bomb", variant, fields);
      const s = summary(sources);
      expect({ variant, some: s.count > 0 }).toEqual({ variant, some: true });
      expect({ variant, early: s.first < at - 1e-9 }).toEqual({ variant, early: false });
      expect({ variant, late: s.last > at + CUE_INFO.bomb.dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ variant, late: false });
      expect({ variant, quiet: s.loudest <= most }).toEqual({ variant, quiet: true });
    }
  });

  test("the pitch climbs with the fuse: the last beep's tone is higher than the first's", () => {
    const pitch = (amount: number): number => Math.max(...sourcesOf("bomb", "beep", { amount }).sources.map((n) => (n.kind === "oscillator" ? (n.param("frequency").events[0]?.value ?? 0) : 0)));
    expect(pitch(1)).toBeGreaterThan(pitch(0));
  });
});

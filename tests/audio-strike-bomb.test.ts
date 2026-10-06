/**
 * The bomb heard (docs/plan M6.4; audio/cues-strike.ts, synth-strike.ts, work-sounds.ts): each beep of the fuse is the
 * sim's `noise`, placed where the bomb is — one short, thin, high tone (CS2's register), at one height from the first
 * beep to the last; the hands at work on it — a plant's seven keypad presses (by the item planted), a defuse's cutters —
 * are followed by the same service as a lock's, and stop when the work is broken off; every recipe starts its sources
 * at its time and ends them within its voice's time, at the level it should peak, and loops nothing.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { WorkSounds } from "../src/audio/work-sounds";
import { BOMB_SOUNDS, BOMB_WORK_SOUNDS, ITEM_WORK_SOUNDS } from "../src/client/looks/strike/sounds";
import { BOMBS } from "../src/sim/content";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { DEFUSE_BOMB } from "../src/sim/strike/bomb-types";
import type { KnownSoldier } from "../src/sim/known";
import { fakeCore, summary, type FakeNode } from "./audio-fake";
import { FUSE, PLANT } from "./strike-bomb-fixtures";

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
  type Busy = { what: string; item: string; total: number; left: number };
  const soldier = (busy: Busy | null): KnownSoldier =>
    ({ id: 3, alive: true, x: 10, y: 10, aim: 0, busy: busy && { ...busy, ref: -1, hold: 0, speed: 0, hurt: false } }) as unknown as KnownSoldier;
  /** Follow a channel of `total` s for `run` s (then none, to `total`): the cues played, and when (s into it). */
  function follow(what: string, item: string, total: number, run = total): { cue: Cue; at: number }[] {
    const sounds = new WorkSounds();
    const played: { cue: Cue; at: number }[] = [];
    for (let t = 0; t < total; t += 1 / 64) {
      const busy = t < run ? { what, item, total, left: total - t } : null;
      sounds.follow([soldier(busy)], ME, 10, 10, 1 / 64, (cue) => played.push({ cue, at: t }));
    }
    return played;
  }

  test("a plant — the bomb's item, whatever the channel is called —: seven keypad presses spread over its 3.2 s, nothing between them", () => {
    const played = follow("deploy", BOMB_ITEM.id, PLANT);
    expect(played.map((p) => p.cue.variant)).toEqual(Array(7).fill("key"));
    expect(played.every((p) => p.cue.name === "bomb")).toBe(true);
    // Evenly spread: a press each eighth of the plant, the first an eighth in, the last an eighth before its end.
    played.forEach((p, i) => expect(p.at).toBeCloseTo(((i + 1) * PLANT) / 8, 1));
    // Heard where the hands are: a little ahead of the body.
    expect(played[0]!.cue.x).toBeGreaterThan(10);
    expect(ITEM_WORK_SOUNDS[BOMB_ITEM.id]).toMatchObject({ step: "key", rake: "", steps: 8 });
  });

  test("a plant broken off stops the presses; another item's channel of the same name (an ammo box set down) presses no keys", () => {
    expect(follow("deploy", BOMB_ITEM.id, PLANT, 1.3).length).toBe(3);
    expect(follow("deploy", "ammo-box", PLANT)).toEqual([]);
  });

  test("a defuse: cutters at uneven gaps, and a step as each of its fifths passes", () => {
    const played = follow(DEFUSE_BOMB, "", 10);
    expect(played.length).toBeGreaterThan(2);
    expect(played.every((p) => p.cue.name === "bomb" && p.cue.variant === "snip")).toBe(true);
    expect(Object.keys(BOMB_WORK_SOUNDS)).toEqual([DEFUSE_BOMB]);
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
    ["key", {}, 0.3],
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
      // Nothing of its own loops (the desktop app's trap: audio/guard.ts): a source that loops is the engine's noise, cut short.
      for (const n of sources) if (n.loop) expect({ variant, noise: n.kind === "bufferSource" }).toEqual({ variant, noise: true });
    }
  });

  test("the beep: one pure tone, high (2–3 kHz: CS2's C4), at one height from the first beep to the last, gone in under a tenth of a second", () => {
    const tones = (amount: number) => sourcesOf("bomb", "beep", { amount });
    for (const amount of [0, 0.5, 1]) {
      const { sources, at } = tones(amount);
      expect(sources.map((n) => [n.kind, n.type])).toEqual([["oscillator", "sine"]]);
      const hz = sources[0]!.param("frequency").events[0]!.value;
      expect(hz).toBeGreaterThanOrEqual(2000);
      expect(hz).toBeLessThanOrEqual(3000);
      expect(hz).toBe(tones(0).sources[0]!.param("frequency").events[0]!.value);
      // Its envelope is down by 60–90 ms (the source is stopped a little after, silent).
      const env = sources[0]!.to[0] as FakeNode;
      const fall = env.param("gain").events.at(-1)!;
      expect(fall.time - at).toBeGreaterThanOrEqual(0.06);
      expect(fall.time - at).toBeLessThanOrEqual(0.09);
    }
  });

  test("a key: a crisp click and the key's soft tone (one of a keypad's), short", () => {
    const { sources, at } = sourcesOf("bomb", "key");
    const tones = sources.filter((n) => n.kind === "oscillator" && n.type === "sine").map((n) => n.param("frequency").events[0]!.value);
    expect(tones.length).toBe(1);
    expect(tones[0]).toBeGreaterThan(1100);
    expect(tones[0]).toBeLessThan(1700);
    expect(sources.some((n) => n.kind === "bufferSource")).toBe(true);
    expect(summary(sources).last - at).toBeLessThan(0.2);
  });
});

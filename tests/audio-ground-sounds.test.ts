/**
 * What the walls-and-ground buildings' sounds are made of (audio/synth-masonry.ts, synth-ground.ts, the `staked`
 * variant in synth-build.ts; their cues: tests/audio-ground.test.ts). Nobody listens in a test: each recipe is played
 * on a fake audio context that remembers what it was asked (tests/audio-fake.ts) and checked for what it builds —
 * that it starts sources, none before its time, all ended within its voice's time, at levels that sit where they
 * should; that a count ends by itself and climbs; that a slide is kept up for as long as the leaf takes; that plate
 * is lower and longer than sheet; that wire never catches twice the same — and that each can be played by name.
 */
import { describe, expect, test } from "bun:test";
import { SOUNDS } from "../src/audio/catalog";
import { CUE_INFO, makeCue, type Cue } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import type { GateWork, PadWork } from "../src/sim/build/types";
import { PAD_ENTRANCE, SANDBAGS, TEAM_GATE } from "../src/sim/content/buildings/ground";
import { fakeCore, summary, type FakeNode, type FakeParam } from "./audio-fake";

const GATE = TEAM_GATE.works.find((w): w is GateWork => w.kind === "gate")!;
const PAD = PAD_ENTRANCE.works.find((w): w is PadWork => w.kind === "pad")!;

/** `fn` with Math.random drawing a fixed sequence (a recipe's wobble is random: two plays are compared, not hoped to differ). */
function seeded<T>(seed: number, fn: () => T): T {
  const random = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = random;
  }
}

/** Play one `build` cue in the head at `at` on a fresh fake engine: the sources it started. */
function sourcesOf(variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue("build", 0, 0, { variant, ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

/** A source's own pitch as it starts: an oscillator's first frequency, a noise burst's filter's (Hz). */
function pitchOf(source: FakeNode): number {
  const tuned = source.kind === "oscillator" ? source : (source.to[0] as FakeNode);
  return tuned.param("frequency").events.find((e) => e.kind === "set")?.value ?? 0;
}

/** A source's envelope (the first gain it runs through): when it is at its loudest (context s), and how loud. */
function crestOf(source: FakeNode): { at: number; level: number } {
  let node = source.to[0] as FakeNode;
  while (node.kind !== "gain") node = node.to[0] as FakeNode;
  const env: FakeParam = node.param("gain");
  const top = env.events.reduce((a, b) => (b.value > a.value ? b : a));
  return { at: top.time, level: top.value };
}

describe("what each sound is made of", () => {
  /** Every variant a material takes, with the loudest any one of its sources may peak (tests/audio-build.test.ts's own bounds). */
  const BUILT: readonly (readonly [string, number])[] = [
    ["blow", 0.5],
    ["site", 0.4],
    ["built", 0.55],
    ["repaired", 0.5],
    ["fitted", 0.5],
    ["dismantled", 0.45],
    ["hit", 0.6],
    ["wreck", 0.65],
  ];
  /** What the walls-and-ground buildings do, each with what it is usually made of and the loudest any one of its sources may peak. */
  const DONE: readonly (readonly [string, Partial<Cue>, number])[] = [
    ["staked", { surface: "sand" }, 0.35],
    ["gate-open", { surface: "metal", amount: GATE.slide }, 0.4],
    ["gate-close", { surface: "metal", amount: GATE.slide }, 0.4],
    ["gate-shut", { surface: "metal" }, 0.35],
    ["plate", { surface: "metal", amount: 1 }, 0.3],
    ["snag", { surface: "metal" }, 0.25],
    ["snip", { surface: "metal" }, 0.3],
    ["cut", { surface: "metal" }, 0.35],
    ["rung", { surface: "wood", amount: 0.5 }, 0.2],
    ["climbed", { surface: "wood" }, 0.4],
    ["pad-charging", { surface: "metal", amount: PAD.dwell }, 0.15],
    ["pad-sent", { surface: "metal" }, 0.4],
    ["pad-received", { surface: "metal" }, 0.4],
    ["pad-jammed", { surface: "metal" }, 0.3],
  ];

  function sits(variant: string, fields: Partial<Cue>, most: number): void {
    const { sources, at } = sourcesOf(variant, fields);
    const s = summary(sources);
    const what = { variant, surface: fields.surface ?? null };
    expect({ ...what, some: s.count > 0 }).toEqual({ ...what, some: true });
    expect({ ...what, early: s.first < at - 1e-9 }).toEqual({ ...what, early: false });
    expect({ ...what, late: s.last > at + CUE_INFO.build.dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ late: false });
    expect({ ...what, loud: s.loudest > most, peak: +s.loudest.toFixed(3) }).toMatchObject({ loud: false });
    expect(s.loudest).toBeGreaterThan(0.01);
  }

  test("sand and concrete: every variant starts sources at its time or after, ends them within its voice's time, and peaks where the others do", () => {
    for (const [variant, most] of BUILT) for (const surface of ["sand", "stone"] as const) for (const amount of [0, 1]) sits(variant, { surface, amount }, most);
  });

  test("what the buildings do: the same, in what each is made of and in what it is not", () => {
    for (const [variant, fields, most] of DONE) {
      sits(variant, fields, most);
      for (const surface of ["metal", "wood", "stone", null] as const) sits(variant, { ...fields, surface }, most);
    }
  });

  test("a cue's own gain scales each: a gate's is made to carry, the local player's own snag is louder", () => {
    for (const [variant, fields] of DONE) {
      const loudest = (gain: number): number => seeded(3, () => summary(sourcesOf(variant, { ...fields, gain }).sources).loudest);
      expect({ variant, scaled: Math.abs(loudest(1.3) - loudest(1) * 1.3) < 1e-9 }).toEqual({ variant, scaled: true });
    }
  });

  test("a bag laid is a small, short thing — it comes every 1.8 s —; a wall coming down is the biggest thing concrete does, its tail short", () => {
    const of = (variant: string, surface: "sand" | "stone") => {
      const { sources, at } = sourcesOf(variant, { surface, amount: 1 });
      const s = summary(sources);
      return { last: s.last - at, loudest: s.loudest, sum: s.sum };
    };
    expect(of("built", "sand").last).toBeLessThan(0.7);
    expect(of("built", "sand").last).toBeLessThan(SANDBAGS.buildTime / 2);
    expect(of("built", "sand").loudest).toBeLessThan(0.5);
    expect(of("wreck", "stone").loudest).toBeGreaterThan(of("blow", "stone").loudest);
    expect(of("wreck", "stone").sum).toBeGreaterThan(of("built", "stone").sum);
    expect(of("wreck", "sand").sum).toBeGreaterThan(of("built", "sand").sum);
    expect(of("wreck", "stone").last).toBeLessThan(1.1);
    // Half a wall is a smaller heap.
    const heap = (amount: number): number => summary(sourcesOf("wreck", { surface: "stone", amount }).sources).loudest;
    expect(heap(0)).toBeLessThan(heap(1));
  });

  test("a round that did nothing to a wall or a gate is heard as loud as one that did", () => {
    const loudest = (variant: string, surface: "sand" | "stone" | "metal", amount: number): number => summary(sourcesOf(variant, { surface, amount }).sources).loudest;
    expect(loudest("hit", "stone", 0)).toBeCloseTo(loudest("hit", "stone", 1), 6);
    expect(loudest("plate", "metal", 0)).toBeCloseTo(loudest("plate", "metal", 1), 6);
    expect(loudest("hit", "sand", 0)).toBeGreaterThan(0.3);
    expect(loudest("hit", "stone", 0)).toBeGreaterThan(0.3);
    expect(loudest("plate", "metal", 0)).toBeGreaterThan(0.2);
  });

  test("a gate's plate clangs lower and longer than sheet steel pings; concrete does not ring at all", () => {
    const notes = (variant: string, surface: "metal" | "stone") => {
      const { sources, at } = sourcesOf(variant, { surface, amount: 1 });
      const tones = sources.filter((s) => s.kind === "oscillator");
      return { ringing: Math.max(0, ...tones.map((s) => (s.stopped ?? at) - at)), lowestRing: Math.min(...tones.filter((s) => (s.stopped ?? at) - at > 0.15).map(pitchOf)) };
    };
    const plate = notes("plate", "metal");
    const sheet = notes("hit", "metal");
    expect(plate.ringing).toBeGreaterThan(sheet.ringing * 1.5);
    expect(plate.lowestRing).toBeLessThan(sheet.lowestRing / 2);
    expect(notes("hit", "stone").ringing).toBeLessThan(0.15);
  });

  test("a count ends by itself, about when the jump would be — whoever stood there may have stepped off", () => {
    const span = (amount: number) => {
      const { sources, at } = sourcesOf("pad-charging", { surface: "metal", amount });
      return summary(sources).last - at;
    };
    expect(span(PAD.dwell)).toBeGreaterThan(PAD.dwell);
    expect(span(PAD.dwell)).toBeLessThan(PAD.dwell + 0.2);
    // A shorter count is a shorter sound; nothing said, a second's; a long one is cut to the voice's time.
    expect(span(0.5)).toBeLessThan(0.7);
    expect(span(0)).toBeCloseTo(span(1), 6);
    expect(span(9)).toBeLessThan(CUE_INFO.build.dur);
  });

  test("a count climbs: its whine rises all the way, and what is loudest late outweighs what is loudest early", () => {
    const { sources, at } = sourcesOf("pad-charging", { surface: "metal", amount: PAD.dwell });
    const whine = sources.filter((s) => s.kind === "oscillator").map((s) => s.param("frequency").events);
    expect(whine.some((ev) => ev.some((e) => e.kind === "exponential" && e.value > 3 * ev[0]!.value))).toBe(true);
    // Its voices, the relay's clicks aside (they are over in a moment), by when each is at its loudest.
    const voices = sources.filter((s) => (s.stopped ?? 0) - (s.started ?? 0) > 0.2).map(crestOf);
    const level = (from: number, to: number): number => voices.filter((v) => v.at - at >= from * PAD.dwell && v.at - at < to * PAD.dwell).reduce((sum, v) => sum + v.level, 0);
    expect(level(0, 1 / 3)).toBeGreaterThan(0);
    expect(level(1 / 3, 2 / 3)).toBeGreaterThan(level(0, 1 / 3));
    expect(level(2 / 3, 1.01)).toBeGreaterThan(level(1 / 3, 2 / 3));
    // Nothing is at its loudest after the jump would have been.
    expect(Math.max(...voices.map((v) => v.at - at))).toBeLessThan(PAD.dwell);
  });

  test("a gate's slide lasts as long as its leaf takes — its rumble kept up all the way —, then it stops; home, its plate rings on", () => {
    const of = (variant: string, amount: number) => {
      const { sources, at } = sourcesOf(variant, { surface: "metal", amount });
      const s = summary(sources);
      const rumble = sources.filter((n) => n.kind === "bufferSource" && (n.to[0] as FakeNode).type === "lowpass").map((n) => (n.started ?? 0) - at);
      const tones = sources.filter((n) => n.kind === "oscillator");
      // Its stop is the last thing to start; its longest note, and its loudest.
      return { last: s.last - at, stop: Math.max(...sources.map((n) => (n.started ?? 0) - at)), rumble, rings: Math.max(...tones.map((n) => (n.stopped ?? 0) - (n.started ?? 0))), note: summary(tones).loudest };
    };
    expect(of("gate-open", 0.45).stop - of("gate-open", 0.2).stop).toBeCloseTo(0.25, 6);
    expect(of("gate-open", GATE.slide).stop).toBeCloseTo(GATE.slide, 1);
    // A beat of the rumble at least every tenth of a second, from the start of the slide to its end.
    const { rumble } = of("gate-open", GATE.slide);
    expect(rumble.length).toBeGreaterThanOrEqual(3);
    expect(rumble[0]!).toBeLessThan(0.05);
    for (let i = 1; i < rumble.length; i++) expect(rumble[i]! - rumble[i - 1]!).toBeLessThan(0.12);
    expect(GATE.slide - rumble[rumble.length - 1]!).toBeLessThan(0.12);
    // A slower leaf is voiced no longer than the voice has time for.
    expect(of("gate-open", 9).stop).toBeLessThan(0.55);
    expect(of("gate-open", 9).last).toBeLessThan(CUE_INFO.build.dur);
    // Home is the bigger of the two: the leaf's weight against its post, and the plate ringing on after it.
    expect(of("gate-shut", 0).note).toBeGreaterThan(of("gate-open", GATE.slide).note * 1.5);
    expect(of("gate-shut", 0).rings).toBeGreaterThan(of("gate-open", GATE.slide).rings * 1.5);
    expect(of("gate-shut", 0).rings).toBeGreaterThan(0.5);
  });

  test("wire catching is short and small, and never twice the same", () => {
    const play = (seed: number) => seeded(seed, () => sourcesOf("snag", { surface: "metal" }));
    const a = play(11);
    const b = play(12);
    const again = play(11);
    for (const { sources, at } of [a, b]) {
      const s = summary(sources);
      expect(s.last - at).toBeLessThan(0.3);
      expect(s.loudest).toBeLessThan(0.25);
    }
    const shape = (x: { sources: FakeNode[]; at: number }): string => x.sources.map((s) => `${s.kind}@${((s.started ?? 0) - x.at).toFixed(4)}:${pitchOf(s).toFixed(1)}`).join(" ");
    expect(shape(a)).toBe(shape(again));
    expect(shape(a)).not.toBe(shape(b));
    // Twenty in a row: no two alike.
    const many = Array.from({ length: 20 }, (_, i) => shape(play(100 + i)));
    expect(new Set(many).size).toBe(20);
  });

  test("a rung higher up the ladder is a higher note", () => {
    const low = seeded(5, () => pitchOf(sourcesOf("rung", { surface: "wood", amount: 0 }).sources[0]!));
    const high = seeded(5, () => pitchOf(sourcesOf("rung", { surface: "wood", amount: 1 }).sources[0]!));
    expect(high).toBeGreaterThan(low * 1.1);
  });
});

describe("the catalog", () => {
  test("every walls-and-ground sound can be played by name: each of its cues has its recipe, starts something, and fits its spec's seconds", () => {
    const names = ["build-staked", "sandbags-laid", "sandbags-hit", "sandbags-wreck", "sandbags-down", "wall-laid", "wall-hit", "wall-wreck", "wall-down", "gate", "gate-far", "gate-hit", "wire-snag", "wire-snag-own", "wire-cut", "tower-climb", "tower-down", "pad-count", "pad-jump", "pad-departure", "pad-arrival", "pad-jammed"];
    for (const name of names) {
      const spec = SOUNDS.find((s) => s.name === name);
      expect({ name, found: spec !== undefined }).toEqual({ name, found: true });
      for (const { at, cue } of spec!.cues) {
        const { core, ctx } = fakeCore();
        const mark = ctx.nodes.length;
        expect(playCue(core, makeCue(cue.name, 0, 0, cue), emptyPlacement(), null, 3)).not.toBeNull();
        const s = summary(ctx.sources(mark));
        expect({ name, cue: cue.variant, some: s.count > 0 }).toEqual({ name, cue: cue.variant, some: true });
        expect({ name, cue: cue.variant, cut: at + (cue.delay ?? 0) + (s.last - 3) > spec!.seconds }).toEqual({ name, cue: cue.variant, cut: false });
      }
    }
  });
});

/**
 * Capture the Flag heard (audio/cues-ctf.ts, audio/synth-ctf.ts): a flag's news is a sting in the head, its variant
 * good or bad for the listener's side; every sting is one-shots that stop by themselves within the voice's time (no
 * loop: the desktop app's looped-buffer trap, audio/guard.ts, never meets them), quieter than a kill's tick, a capture
 * the fullest of them; the catalog plays each.
 */
import { describe, expect, test } from "bun:test";
import { SOUNDS } from "../src/audio/catalog";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import type { SimEvent } from "../src/sim/events";
import { fakeCore, summary, type FakeNode } from "./audio-fake";

/** Play one cue in the head at `at` on a fresh fake engine: the sources it started. */
function sourcesOf(name: CueName, variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue(name, 0, 0, { variant, positional: false, ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

const WORDS = ["take", "drop", "return", "capture"] as const;
const VARIANTS = WORDS.flatMap((w) => [`${w}-good`, `${w}-bad`]);

describe("the flags' stings", () => {
  test("every one starts at its time, stops by itself within the voice's time, and stays under a kill's tick", () => {
    const kill = summary(sourcesOf("hitMarker", "kill").sources).loudest;
    for (const variant of VARIANTS) {
      const { sources, at } = sourcesOf("flag", variant);
      const s = summary(sources);
      expect({ variant, some: s.count > 0, early: s.first < at - 1e-9 }).toEqual({ variant, some: true, early: false });
      expect({ variant, late: s.last > at + CUE_INFO.flag.dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ variant, late: false });
      expect({ variant, loud: s.loudest > kill * 2 }).toEqual({ variant, loud: false });
      expect(s.loudest).toBeGreaterThan(0.01);
    }
    // A capture is the match's news: the fullest of them.
    const peak = (v: string): number => summary(sourcesOf("flag", v).sources).loudest;
    expect(peak("capture-good")).toBeGreaterThanOrEqual(peak("take-good"));
  });

  test("a flag's event is one sting in the head, whatever the listener's side, for every piece of news", () => {
    for (const what of ["taken", "dropped", "returned", "captured"]) {
      const e = { type: "flag", what, entityId: 1, team: 0, by: 2, side: 1, x: 3, y: 4, note: "", value: 0 } as SimEvent;
      const out: Cue[] = [];
      cuesFor(e, { localId: 2, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5, teamOf: () => 1 }, out);
      expect(out.map((c) => [c.name, c.positional])).toEqual([["flag", false]]);
    }
  });

  test("the catalog has each, by its word and its tone", () => {
    const names = SOUNDS.map((s) => s.name);
    for (const variant of VARIANTS) expect(names).toContain(`flag-${variant}`);
  });
});

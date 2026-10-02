/**
 * Buildings heard (audio/cues-build.ts, synth-build.ts, build-sounds.ts). Nobody listens in a test, so each sound is
 * checked for what it is made of, on a fake audio context that remembers what it was asked (tests/audio-fake.ts):
 * the cues each event makes and where they sound; that every recipe starts sources, none before its time, all ended
 * within its voice's time, at levels that sit where they should; and the builders' blows, on the rig's beat, for as
 * long as the hands work.
 */
import { describe, expect, test } from "bun:test";
import { BuildSounds } from "../src/audio/build-sounds";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { buildingSurface } from "../src/audio/cues-build";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { WORK_BLOW } from "../src/client/rig/kit-hands";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { TICK_DT } from "../src/sim/types";
import { fakeCore, summary, type FakeNode } from "./audio-fake";
import { buildSim, builder, holdUp, putUp, theOne } from "./build-fixtures";
import { addAt } from "./sim-fixtures";

const ME = 1;

function world(over: Partial<CueWorld> = {}): CueWorld {
  return { localId: ME, floorSurface: () => "sand", soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : null), dummyAt: () => null, random: () => 0, ...over };
}

function cues(e: SimEvent): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, world(), out);
  return out;
}

const said = (what: string, def = "floodlight", by = ME): SimEvent => ({ type: "building", entityId: 9, def, what, by, x: 12, y: 6, angle: 0, value: 1 });
const hit = (patch: Partial<SimEventMap["buildingHit"]> = {}): SimEvent => ({ type: "buildingHit", entityId: 9, def: "supply-depot", attackerId: 2, source: "ak47", damage: 7, hpLeft: 100, x: 12.2, y: 6, z: 0.9, angle: 0, damageType: "bullet", head: false, ...patch });
const brief = (list: Cue[]): [CueName, string, string | null][] => list.map((c) => [c.name, c.variant, c.surface]);

describe("what a building's events sound as", () => {
  test("a building sounds of what its look says it is made of", () => {
    expect([buildingSurface("floodlight"), buildingSurface("supply-depot"), buildingSurface("med-tent"), buildingSurface("no-such")]).toEqual(["metal", "wood", "cloth", null]);
  });

  test("a site laid, a building finished, mended, taken down: each its own, where it stands", () => {
    expect(brief(cues(said("site", "supply-depot")))).toEqual([["build", "site", "wood"]]);
    expect(brief(cues(said("built", "med-tent")))).toEqual([["build", "built", "cloth"]]);
    expect(brief(cues(said("repaired")))).toEqual([["build", "repaired", "metal"]]);
    const [down] = cues(said("dismantled", "floodlight", 7));
    expect([down!.name, down!.variant, down!.x, down!.y, down!.positional, down!.local]).toEqual(["build", "dismantled", 12, 6, true, false]);
    expect(cues(said("built"))[0]!.local).toBe(true);
  });

  test("its switch is a breaker's clack — the mains up or down —, its head shot out is glass; warming up says nothing", () => {
    const [on] = cues(said("on"));
    const [off] = cues(said("off"));
    expect([on!.name, on!.variant, on!.amount, off!.amount]).toEqual(["switch", "breaker", 1, 0]);
    const [glass] = cues(said("head"));
    expect([glass!.name, glass!.variant, glass!.z]).toEqual(["build", "glass", 3]);
    expect(cues(said("lit"))).toEqual([]);
    expect(cues(said("dark"))).toEqual([]);
  });

  test("a round rings off it where it struck, harder the more it took; its head rings as steel; a blast is the blast's", () => {
    const [c] = cues(hit());
    expect([c!.name, c!.variant, c!.surface, c!.x, c!.z, c!.amount, c!.source]).toEqual(["build", "hit", "wood", 12.2, 0.9, 0.5, 2]);
    expect(cues(hit({ def: "med-tent", head: true }))[0]!.surface).toBe("metal");
    expect(cues(hit({ damageType: "explosive" }))).toEqual([]);
  });

  test("its break-up carries, by how much of it there was; a refusal is heard only by whoever held the plan up", () => {
    const [w] = cues({ type: "buildingWrecked", entityId: 9, def: "supply-depot", x: 12, y: 6, angle: 0, by: 2, source: "he", progress: 0.5 });
    expect([w!.name, w!.variant, w!.surface, w!.amount, w!.echo]).toEqual(["build", "wreck", "wood", 0.5, true]);
    expect(w!.gain).toBeGreaterThan(1);
    const [no] = cues({ type: "buildRefused", soldierId: ME, def: "floodlight", reason: "no-room", x: 6, y: 5 });
    expect([no!.variant, no!.positional, no!.local]).toEqual(["refused", false, true]);
    expect(cues({ type: "buildRefused", soldierId: 4, def: "floodlight", reason: "no-room", x: 6, y: 5 })).toEqual([]);
  });
});

/** Play one cue in the head at `at` on a fresh fake engine: the sources it started. */
function sourcesOf(variant: string, fields: Partial<Cue> = {}): { sources: FakeNode[]; at: number } {
  const { core, ctx } = fakeCore();
  const at = 3;
  const mark = ctx.nodes.length;
  const voice = playCue(core, makeCue("build", 0, 0, { variant, ...fields }), emptyPlacement(), null, at);
  expect(voice).not.toBeNull();
  return { sources: ctx.sources(mark), at };
}

describe("what each sound is made of", () => {
  const MADE = ["metal", "wood", "cloth"] as const;
  /** Every variant, with the loudest any one of its sources may peak. */
  const SOUNDS: readonly (readonly [string, number])[] = [
    ["blow", 0.5],
    ["site", 0.4],
    ["built", 0.55],
    ["repaired", 0.5],
    ["dismantled", 0.45],
    ["hit", 0.6],
    ["glass", 0.55],
    ["wreck", 0.65],
    ["refused", 0.2],
  ];

  test("every one starts sources at its time or after, ends them all within its voice's time, and peaks where it should", () => {
    for (const [variant, most] of SOUNDS) {
      for (const surface of MADE) {
        const { sources, at } = sourcesOf(variant, { surface, amount: 1 });
        const s = summary(sources);
        expect({ variant, surface, some: s.count > 0 }).toEqual({ variant, surface, some: true });
        expect({ variant, surface, early: s.first < at - 1e-9 }).toEqual({ variant, surface, early: false });
        expect({ variant, surface, late: s.last > at + CUE_INFO.build.dur + 1e-9, last: +(s.last - at).toFixed(3) }).toMatchObject({ late: false });
        expect({ variant, surface, loud: s.loudest > most, peak: +s.loudest.toFixed(3) }).toMatchObject({ loud: false });
        expect(s.loudest).toBeGreaterThan(0.01);
      }
    }
  });

  test("a break-up is the loudest of them and a refusal the smallest; a cue's own gain scales it", () => {
    const loudest = (variant: string, fields: Partial<Cue> = {}): number => summary(sourcesOf(variant, { surface: "metal", amount: 1, ...fields }).sources).loudest;
    expect(loudest("wreck")).toBeGreaterThan(loudest("blow"));
    expect(loudest("refused")).toBeLessThan(loudest("site"));
    expect(loudest("blow", { gain: 0.5 })).toBeCloseTo(loudest("blow") * 0.5, 6);
    // Half a building coming down is a smaller heap.
    expect(loudest("wreck", { amount: 0 })).toBeLessThan(loudest("wreck", { amount: 1 }));
  });
});

describe("a builder's blows", () => {
  test("the wrench comes down on the rig's beat for as long as the hands work, sounding of what is built; let go, it stops", () => {
    const sim = buildSim();
    const b = builder(sim, 10.5, 12.5);
    const sounds = new BuildSounds();
    const played: Cue[] = [];
    const defOf = (id: number): string | null => (sim.world.get(id) as { def?: string } | undefined)?.def ?? null;
    const frame = (fire: boolean): void => {
      sim.step(new Map([[b.id, holdUp("supply-depot", 0, 2, fire)]]));
      sounds.follow(sim.state.soldiers, defOf, b.id, b.x, b.y, TICK_DT, (c) => void played.push(c));
    };
    const seconds = 2.2;
    for (let t = 0; t < seconds; t += TICK_DT) frame(true);
    expect(theOne(sim, "supply-depot").progress).toBeLessThan(1);
    // The first lands after the knee is down and the wrench has come over; then one a beat.
    const expected = Math.floor((seconds - WORK_BLOW.settle) / WORK_BLOW.every - WORK_BLOW.lands) + 1;
    expect(played.length).toBeGreaterThanOrEqual(expected - 1);
    expect(played.length).toBeLessThanOrEqual(expected + 1);
    expect(played.every((c) => c.name === "build" && c.variant === "blow" && c.surface === "wood" && c.local)).toBe(true);
    // At the work, not at the builder's feet.
    expect(played[0]!.x).toBeGreaterThan(b.x + 0.3);
    const n = played.length;
    for (let t = 0; t < 1.5; t += TICK_DT) frame(false);
    expect(played).toHaveLength(n);
  });

  test("only hands within earshot are heard; another's blows are not the local player's", () => {
    const sim = buildSim();
    const far = addAt(sim, 3.5, 3.5);
    const b = builder(sim, 30.5, 20.5);
    putUp(sim, "floodlight", b, 32.5, 20.5, 0, 0.3);
    const sounds = new BuildSounds();
    const played: Cue[] = [];
    const defOf = (id: number): string | null => (sim.world.get(id) as { def?: string } | undefined)?.def ?? null;
    const run = (lx: number, ly: number): void => {
      for (let t = 0; t < 1.6; t += TICK_DT) {
        sim.step(new Map([[b.id, holdUp("floodlight", 0, 2, true)]]));
        sounds.follow(sim.state.soldiers, defOf, far.id, lx, ly, TICK_DT, (c) => void played.push(c));
      }
    };
    run(b.x + 60, b.y);
    expect(played).toHaveLength(0);
    run(b.x + 6, b.y);
    expect(played.length).toBeGreaterThan(0);
    expect(played.every((c) => c.surface === "metal" && !c.local && c.source === b.id)).toBe(true);
  });
});

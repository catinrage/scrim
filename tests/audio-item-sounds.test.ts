/** Shared foley families and dedicated sounds actually schedule decoded, spatial voice samples. */
import { expect, test } from "bun:test";
import { ItemSounds, handlingFamily, itemClipOf } from "../src/audio/item-sounds";
import { makeCue, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { fakeCore } from "./audio-fake";

test("weapons share foley, armour families differ, and special items have dedicated foley", () => {
  expect(handlingFamily("ak47")).toBe(handlingFamily("m4a4"));
  expect(handlingFamily("vest-light")).toBe("armour-light");
  expect(handlingFamily("juggernaut")).toBe("armour-heavy");
  expect(handlingFamily("drone")).toBe("drone");
  expect(handlingFamily("stormcaller-staff")).toBe("storm-staff");
});

test("pickup/drop, an actual noise event and the mine warning start recorded sources after decoding", async () => {
  const { core, ctx } = fakeCore();
  const buffer = ctx.createBuffer(1, 44100, 44100) as AudioBuffer;
  Object.assign(ctx, { decodeAudioData: async () => buffer });
  const bank = new ItemSounds(async () => new ArrayBuffer(1));
  const pickup = makeCue("pickup", 0, 0, { weapon: "vest-light" });
  expect(bank.schedule(core, core.sfx!, 1, pickup)).toBe(false);
  bank.follow(ctx as unknown as BaseAudioContext);
  await Bun.sleep(0);
  expect(bank.schedule(core, core.sfx!, 1, pickup)).toBe(true);
  expect(bank.schedule(core, core.sfx!, 2, makeCue("drop", 0, 0, { weapon: "drone" }))).toBe(true);
  const world = { localId: 1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0 } as CueWorld;
  const noise: Cue[] = [];
  cuesFor({ type: "noise", x: 1, y: 1, z: 0, source: "noise-maker", by: 1, sourceId: 7, reach: 14, audible: 70 }, world, noise);
  expect(noise.map(itemClipOf)).toEqual(["noise-maker-rattle"]);
  expect(bank.schedule(core, core.sfx!, 3, noise[0]!)).toBe(true);
  const warning: Cue[] = [];
  cuesFor({ type: "mineTrip", entityId: 8, def: "ap-mine", item: "ap-mine", by: 1, x: 1, y: 1, z: 0, delay: 0.25, bound: 0.95 }, world, warning);
  const beep = warning.find((c) => c.variant === "pressure")!;
  expect(bank.schedule(core, core.sfx!, 4, beep)).toBe(true);
  const sources = ctx.nodes.filter((n) => n.kind === "bufferSource" && n.buffer === buffer && n.started !== null);
  expect(sources).toHaveLength(4);
  expect(sources.at(-1)!.stopped).toBe(4.25);
});

test("cuffing and uncuffing play their own recorded clips, separate from item handling", async () => {
  const { core, ctx } = fakeCore();
  const buffer = ctx.createBuffer(1, 28224, 44100) as AudioBuffer;
  Object.assign(ctx, { decodeAudioData: async () => buffer });
  const bank = new ItemSounds(async () => new ArrayBuffer(1));
  bank.follow(ctx as unknown as BaseAudioContext);
  await Bun.sleep(0);
  const world = { localId: 1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0 } as CueWorld;
  for (const [what, clip] of [["cuffing", "cuffs-apply"], ["caught", "cuffs-apply"], ["freed", "cuffs-release"]]) {
    const cues: Cue[] = [];
    cuesFor({ type: "heist", what: what!, phase: "stealth", by: 2, target: 1, entityId: 9, x: 3, y: 4, value: 0, note: "cuffs" }, world, cues);
    expect(cues).toHaveLength(1);
    expect(itemClipOf(cues[0]!)).toBe(clip!);
    expect(bank.schedule(core, core.sfx!, 1, cues[0]!)).toBe(true);
  }
  expect(itemClipOf(makeCue("pickup", 0, 0, { weapon: "ak47" }))).toBe("weapon-pickup");
  expect(itemClipOf(makeCue("drop", 0, 0, { weapon: "ak47" }))).toBe("weapon-drop");
  expect(ctx.nodes.filter((n) => n.kind === "bufferSource" && n.buffer === buffer && n.started !== null)).toHaveLength(3);
});

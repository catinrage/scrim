/** A native round-end event must reach the announcer, once, for every listener. */
import { expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import { ANNOUNCER_CLIPS } from "../src/audio/announcer-clips";
import { RoundAnnouncer } from "../src/audio/round-announcer";
import type { ClientContext } from "../src/client/system";
import { Sim } from "../src/sim/sim";
import { fakeCore, type FakeNode, type FakeParam } from "./audio-fake";
import { RANGE } from "./sim-fixtures";

test("round-end announcements sound once; a repeated event and a new round do not repeat the result", async () => {
  const sim = new Sim(RANGE, { mode: "tdm", rules: { playAfterEnd: true } });
  Object.assign(sim.state.mode.state, { phase: "over", winner: 0 });
  const { core } = fakeCore();
  const director = new AudioDirector(core);
  director.attach({ localId: -1, sim } as unknown as ClientContext);
  try {
    const e = { mode: "tdm", what: "end", winner: 0, match: 1 };
    sim.events.emit("mode", e);
    expect(director.stats().played.announcer).toBe(1);
    expect(core.sources).toBeGreaterThan(0);
    sim.events.emit("mode", e);
    expect(director.stats().played.announcer).toBe(1);
    sim.events.emit("mode", { ...e, what: "start", match: 2 });
    expect(director.stats().played.announcer).toBe(1);
  } finally { director.dispose(); }
});

test("bundled speech waits for decoding, cancels stale results, follows effects volume and stops at a new round", async () => {
  const sim = new Sim(RANGE, { mode: "tdm", rules: { playAfterEnd: true } });
  Object.assign(sim.state.mode.state, { phase: "over", winner: 0 });
  const game = { sim, localId: -1, settings: { volumeSfx: 0.4 } } as unknown as ClientContext;
  const { core, ctx } = fakeCore();
  const buffer = ctx.createBuffer(1, 44100, 44100) as AudioBuffer;
  Object.assign(ctx, { decodeAudioData: async () => buffer });
  let finish!: (bytes: ArrayBuffer) => void;
  const bytes = new Promise<ArrayBuffer>((resolve) => { finish = resolve; });
  const announcer = new RoundAnnouncer(core, () => bytes);
  const event = { mode: "tdm", what: "end", winner: 0, match: 1 };
  announcer.follow(0.4);
  announcer.handle(event, game);
  announcer.handle({ ...event, what: "start", match: 2 }, game);
  finish(new ArrayBuffer(1));
  await Bun.sleep(0);
  const spoken = () => ctx.nodes.filter((n) => n.kind === "bufferSource" && n.buffer === buffer && n.started !== null);
  expect(spoken()).toHaveLength(0);
  expect(announcer.handle({ ...event, match: 2 }, game)).toBe(true);
  await Bun.sleep(0);
  expect(spoken()).toHaveLength(1);
  const voice = spoken()[0]!;
  expect(voice.stopped!).toBeGreaterThan(voice.started!);
  announcer.follow(0);
  expect(((voice.to[0] as FakeNode).gain as FakeParam).value).toBe(0);
  announcer.handle({ ...event, what: "start", match: 3 }, game);
  expect(voice.disconnected).toBe(true);
  announcer.reset();
});

/** An announcer whose clips decode to buffers of their own, and the clip a test hears. */
function namedClips() {
  const sim = new Sim(RANGE, { mode: "elimination" });
  const { core, ctx } = fakeCore();
  const byUrl = new Map(ANNOUNCER_CLIPS.all.map((c) => [c.url, ctx.createBuffer(1, 44100, 44100) as AudioBuffer]));
  const urlOf = new Map<ArrayBuffer, string>();
  Object.assign(ctx, { decodeAudioData: async (bytes: ArrayBuffer) => byUrl.get(urlOf.get(bytes)!)! });
  const announcer = new RoundAnnouncer(core, async (url) => { const b = new ArrayBuffer(1); urlOf.set(b, url); return b; });
  const heard = () => ctx.nodes.filter((n) => n.kind === "bufferSource" && n.started !== null).map((n) => ANNOUNCER_CLIPS.all.find((c) => byUrl.get(c.url) === n.buffer)?.id).filter(Boolean);
  return { sim, announcer, heard };
}

test("a round won in a game of rounds names the winning side once; a drawn round says so", async () => {
  const { sim, announcer, heard } = namedClips();
  const game = { sim, localId: -1 } as unknown as ClientContext;
  const won = { what: "won", round: 1, team: 1, by: -1, value: 1, note: "eliminated" };
  expect(announcer.handleRound({ ...won, what: "live" }, game)).toBe(false);
  expect(announcer.handleRound(won, game)).toBe(true);
  expect(announcer.handleRound(won, game)).toBe(false);
  await Bun.sleep(0);
  expect(heard()).toEqual(["taskforce-win"]);
  expect(announcer.handleRound({ ...won, round: 2, team: -1, note: "time" }, game)).toBe(true);
  await Bun.sleep(0);
  expect(heard()).toEqual(["taskforce-win", "round-draw"]);
  announcer.reset();
});

test("Strike's rounds reach the announcer through the director, and its match end names the winners", async () => {
  const sim = new Sim(RANGE, { mode: "strike" });
  const { core } = fakeCore();
  const director = new AudioDirector(core);
  director.attach({ localId: -1, sim } as unknown as ClientContext);
  try {
    sim.events.emit("strike", { what: "won", round: 3, team: 0, side: 0, by: -1, value: 2, note: "exploded" });
    expect(director.stats().played.announcer).toBe(1);
    sim.events.emit("round", { what: "won", round: 4, team: 0, by: -1, value: 3, note: "eliminated" });
    expect(director.stats().played.announcer).toBe(2);
  } finally { director.dispose(); }
  const { announcer, heard } = namedClips();
  const strike = new Sim(RANGE, { mode: "strike", rules: { playAfterEnd: true } });
  Object.assign(strike.state.mode.state, { phase: "end", champion: 0 });
  expect(announcer.handle({ mode: "strike", what: "end", winner: 0, match: 1 }, { sim: strike, localId: -1 } as unknown as ClientContext)).toBe(true);
  await Bun.sleep(0);
  expect(heard()).toEqual(["raiders-win"]);
  announcer.reset();
});

test("a heist over names the side that won it, once", async () => {
  const { announcer, heard } = namedClips();
  const sim = new Sim(RANGE, { mode: "heist" });
  const game = { sim, localId: -1 } as unknown as ClientContext;
  const e = { what: "won", phase: "", by: -1, target: -1, entityId: -1, x: 0, y: 0, value: 3, note: "" } as unknown as Parameters<RoundAnnouncer["handleHeist"]>[0];
  expect(announcer.handleHeist({ ...e, what: "loot" }, game)).toBe(false);
  expect(announcer.handleHeist(e, game)).toBe(true);
  expect(announcer.handleHeist(e, game)).toBe(false);
  await Bun.sleep(0);
  expect(heard()).toEqual(["thieves-win"]);
  sim.state.time += 1;
  expect(announcer.handleHeist({ ...e, what: "lost" }, game)).toBe(true);
  await Bun.sleep(0);
  expect(heard()).toEqual(["thieves-win", "guards-win"]);
  announcer.reset();
});

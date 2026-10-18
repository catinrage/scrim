/** A native round-end event must reach the announcer, once, for every listener. */
import { expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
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

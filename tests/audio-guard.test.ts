/**
 * The guard on the game's sound (audio/guard.ts; audio/engine.ts `watch`; audio/director.ts): a master chain that
 * carries a sample that is no number — or is handed a level no sound reaches — is silent for good, so the engine
 * cuts the mix that carried it, makes the chain anew and has the beds start again; the fault is named by its bus and
 * counted, and the game says so once.
 *
 * The judgement on plain numbers; the healing over the fake context that keeps the graph (tests/fake-audio.ts), whose
 * analysers read what a test tells them to. What a real browser's chain does with such a sample is the shot
 * harness's `sound-guard` scenario.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import { ChainWatch, FaultBook, faulty, GUARD, measure, MIX_POINTS, nameFault, SoundGuard, emptyReading, type FaultPlace, type FaultReport, type FaultWord, type MixPoint, type Reading } from "../src/audio/guard";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { AudioStats } from "../src/audio/director";
import { mapById } from "../src/maps";
import { faultLine, silencedLine, SoundNotice, soundNotice, SOUND_NOTICE_SECONDS } from "../src/ui/sound-notice";
import type { Toast } from "../src/ui/kit/toast";
import { fakeCore } from "./audio-fake";
import { FakeAudioContext, withFakeAudio, type FakeNode } from "./fake-audio";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const reading = (peak: number, bad = 0): Reading => ({ peak, bad, power: peak * peak });
const report = (where: FaultPlace, at: number, seen = true): FaultReport => ({ kind: "not a number", where, seen, points: [], at, handed: { peak: 0, bad: 512 }, gave: { peak: 0, bad: 512 } });
const points = (...bad: MixPoint[]): Record<MixPoint, boolean> => Object.fromEntries(MIX_POINTS.map((p) => [p, bad.includes(p)])) as Record<MixPoint, boolean>;

describe("the guard's judgement, on plain numbers", () => {
  test("a window is read to its highest finite level, its samples that are no number, and the mean square of the rest", () => {
    // Arrange
    const out = emptyReading();

    // Act
    measure(new Float32Array([0.5, -2, Number.NaN, Infinity, -Infinity, 0]), out);

    // Assert
    expect(out.peak).toBe(2);
    expect(out.bad).toBe(3);
    expect(out.power).toBeCloseTo((0.25 + 4 + 0) / 3, 9);
    expect(measure(new Float32Array(8), out)).toEqual({ peak: 0, bad: 0, power: 0 });
    expect(measure(new Float32Array([Number.NaN, Number.NaN]), out)).toEqual({ peak: 0, bad: 2, power: 0 });
  });

  test("what the game sounds like is no fault, however loud and however long", () => {
    const watch = new ChainWatch();
    // A firefight in a storm, handed to the chain far over full scale; out of it, the clipper's ceiling.
    for (let i = 0; i < 500; i++) expect(watch.judge(reading(i % 7 === 0 ? 12 : 2.5), reading(0.985))).toBeNull();
    // Silence is none either.
    expect(watch.judge(reading(0), reading(0))).toBeNull();
  });

  test("a sample that is no number, handed to the chain or given out by it, is a fault at once", () => {
    expect(new ChainWatch().judge(reading(0.4, 1), reading(0.4))).toBe("not a number");
    // The mix is clean again and the chain is not: its compressor never forgets.
    expect(new ChainWatch().judge(reading(0.4), reading(0, 512))).toBe("not a number");
  });

  test("a runaway is a level no sound reaches, held for two readings: one reading is not one", () => {
    const watch = new ChainWatch();
    // One reading past it, then back: not a fault.
    expect(watch.judge(reading(GUARD.runaway * 2), reading(0.98))).toBeNull();
    expect(watch.judge(reading(3), reading(0.98))).toBeNull();
    expect(watch.judge(reading(GUARD.runaway), reading(0.98))).toBeNull();
    // Still there at the next: a filter that feeds itself.
    expect(watch.judge(reading(GUARD.runaway * 3), reading(0.98))).toBe("runaway");
    // The chain made anew is judged from nothing.
    expect(watch.judge(reading(GUARD.runaway * 3), reading(0.98))).toBeNull();
    // A level beyond all doubt is not waited for: what the rain's texture handed the chain in the app.
    expect(new ChainWatch().judge(reading(1.77e10), reading(0.963))).toBe("runaway");
    expect(new ChainWatch().judge(reading(GUARD.beyond), reading(0.98))).toBe("runaway");
    expect(new ChainWatch().judge(reading(GUARD.beyond * 0.99), reading(0.98))).toBeNull();
    expect(faulty(reading(GUARD.runaway))).toBe(true);
    expect(faulty(reading(GUARD.runaway - 1))).toBe(false);
    expect(faulty(reading(0.1, 1))).toBe(true);
  });

  test("the bus is the one that still carries the fault — or, when it had passed, what the filters after the buses remember", () => {
    const cases: readonly (readonly [bad: MixPoint[], where: string, seen: boolean])[] = [
      // A fault that goes on (a filter feeding itself in a bed): the bus carries it.
      [["ambience", "dry"], "ambience", true],
      [["post"], "post", true],
      [["effects", "shelf", "dry"], "effects", true],
      // A voice that sends what it carries into the reverb is the effects' fault, not the reverb's.
      [["effects", "send", "reverb", "shelf", "dry"], "effects", true],
      // The reverb gives out what nobody sent into it: its own.
      [["effects", "reverb", "shelf", "dry"], "reverb", true],
      // A burst that had passed: the effects' shelf remembers it; the mix's low-pass alone, the ambience; nothing, the post bus.
      [["shelf", "dry"], "effects", false],
      [["dry"], "ambience", false],
      [[], "post", false],
    ];
    for (const [bad, where, seen] of cases) expect({ bad, ...nameFault(points(...bad)) }).toEqual({ bad, where, seen } as never);
  });
});

describe("the guard's book", () => {
  test("the game says so once: the first restart is announced, every one after it only counted", () => {
    // Arrange
    const book = new FaultBook();

    // Act
    book.restarted();
    const first = book.record(report("ambience", 12));
    book.restarted();
    const second = book.record(report("effects", 400));
    book.restarted();
    const third = book.record(report("ambience", 900));

    // Assert
    expect([first.announce, second.announce, third.announce]).toEqual([true, false, false]);
    expect(book.stats()).toMatchObject({ restarts: 3, first: { where: "ambience", at: 12 }, last: { where: "ambience", at: 900 } });
  });

  test("a second fault later is counted and kept as the last; the first stays the first, and another match's mix does not make it news again", () => {
    const book = new FaultBook();
    book.restarted();
    expect(book.record(report("post", 3)).announce).toBe(true);
    book.fresh();
    book.restarted();
    const later = book.record(report("reverb", 3000));
    expect(later.announce).toBe(false);
    expect(book.stats()).toMatchObject({ restarts: 2, first: { where: "post" }, last: { where: "reverb", at: 3000 } });
  });

  test("a bus that carried a fault three times within half a minute is left out of the mix, until another match's", () => {
    const book = new FaultBook();
    expect(book.record(report("ambience", 10)).silence).toBeNull();
    expect(book.record(report("ambience", 12)).silence).toBeNull();
    // (Another bus's fault is its own count.)
    expect(book.record(report("effects", 13)).silence).toBeNull();
    expect(book.record(report("ambience", 14)).silence).toBe("ambience");
    expect(book.stats().silenced).toEqual(["ambience"]);
    // It is out already: nothing more to do about it.
    expect(book.record(report("ambience", 15)).silence).toBeNull();
    book.fresh();
    expect(book.stats().silenced).toEqual([]);
    expect(book.record(report("ambience", 16)).silence).toBeNull();
  });

  test("faults far apart are not a bus that keeps failing; nor is one named by what the filters remembered, nor the interface's", () => {
    const book = new FaultBook();
    for (const at of [0, 20, 40, 60, 80]) expect(book.record(report("ambience", at)).silence).toBeNull();
    for (const at of [100, 101, 102, 103]) expect(book.record(report("effects", at, false)).silence).toBeNull();
    for (const at of [200, 201, 202, 203]) expect(book.record(report("interface", at)).silence).toBeNull();
    expect(book.stats().silenced).toEqual([]);
  });
});

/** The guard's own taps on a chain as they are now (its private fields): the analysers a test makes read what it likes. */
function tapsOf(owner: unknown): { pre: FakeNode; post: FakeNode } {
  const { pre, post } = (owner as { guard: { pre: FakeNode; post: FakeNode } }).guard;
  return { pre, post };
}
/** From one reading of the taps to the next (and a little: the fake's clock is a sum of floats). */
const STEP = GUARD.period + 0.01;
/** Does `from` reach `to` along the graph? */
function reaches(from: FakeNode, to: unknown, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return [...from.outputs].some((n) => reaches(n, to, seen));
}
const analysersOn = (node: unknown): FakeNode[] => [...(node as FakeNode).outputs].filter((n) => n.kind === "Analyser");

describe("the guard on a chain", () => {
  test("reads a few times a second by the chain's own clock, and makes nothing while all is well", async () => {
    await withFakeAudio(() => {
      // Arrange: a chain of two nodes, and the guard's taps on its ends.
      const ctx = new FakeAudioContext();
      const real = ctx as unknown as BaseAudioContext;
      const [input, output] = [real.createGain(), real.createGain()];
      const guard = new SoundGuard();
      expect(guard.check(0)).toBeNull();
      guard.tap(real, input, output);
      const made = ctx.nodes.length;

      // Act + Assert: a thousand frames of a healthy chain.
      for (let f = 0; f < 1000; f++) expect(guard.check(f / 60)).toBeNull();
      expect(ctx.nodes.length).toBe(made);
      expect(guard.stats()).toEqual({ restarts: 0, first: null, last: null, silenced: [] });

      // The chain is handed what is no number between two readings: seen at the next, not before.
      const at = 1000 / 60;
      expect(guard.check(at)).toBeNull();
      tapsOf({ guard }).pre.signal = Number.NaN;
      expect(guard.check(at + GUARD.period / 2)).toBeNull();
      expect(guard.check(at + STEP)).toEqual({ fault: "not a number" });
    });
  });

  test("a fault healed is named a reading later, by the mix that was cut — which is then let go", async () => {
    await withFakeAudio(() => {
      // Arrange
      const ctx = new FakeAudioContext();
      const real = ctx as unknown as BaseAudioContext;
      const [input, output] = [real.createGain(), real.createGain()];
      const mix = Object.fromEntries(MIX_POINTS.map((p) => [p, real.createGain()])) as unknown as Record<MixPoint, AudioNode>;
      const guard = new SoundGuard();
      guard.tap(real, input, output);
      tapsOf({ guard }).post.signal = Number.NaN;

      // Act: the fault, and its owner's healing (a chain anew, the old mix handed over).
      expect(guard.check(1)).toEqual({ fault: "not a number" });
      guard.tap(real, input, output);
      guard.healed(real, mix);
      expect(guard.stats()).toMatchObject({ restarts: 1, first: null });
      // The ambience bus of the mix that was cut still carries it.
      for (const p of MIX_POINTS) expect(analysersOn(mix[p])).toHaveLength(1);
      expect(ctx.nodes.find((n) => n.kind === "ConstantSource")!.outputs).toEqual(new Set([mix.shelf, mix.dry] as unknown as FakeNode[]));
      analysersOn(mix.ambience)[0]!.signal = Number.NaN;
      analysersOn(mix.dry)[0]!.signal = Number.NaN;
      expect(guard.check(1.05)).toBeNull();
      const word = guard.check(1 + STEP) as FaultWord;

      // Assert
      expect(word).toMatchObject({ announce: true, silence: null, report: { kind: "not a number", where: "ambience", seen: true, points: ["ambience", "dry"], at: 1, gave: { bad: GUARD.window } } });
      for (const p of MIX_POINTS) expect(analysersOn(mix[p])).toHaveLength(0);
      // The whisper that kept the cut mix's two filters running until they were read: stopped, and off them.
      const whisper = ctx.nodes.find((n) => n.kind === "ConstantSource")!;
      expect([whisper.startedAt !== undefined, whisper.stopAt !== undefined, whisper.outputs.size]).toEqual([true, true, 0]);
      // The chain made in its place is judged from the reading after.
      expect(guard.check(1 + 2 * STEP)).toBeNull();
      expect(guard.stats()).toMatchObject({ restarts: 1, first: { where: "ambience" }, last: { where: "ambience" } });
    });
  });

  test("off, it reads nothing; a clock that went back is read at once", async () => {
    await withFakeAudio(() => {
      const ctx = new FakeAudioContext();
      const real = ctx as unknown as BaseAudioContext;
      const guard = new SoundGuard();
      guard.tap(real, real.createGain(), real.createGain());
      tapsOf({ guard }).pre.signal = Infinity;
      guard.armed = false;
      expect(guard.check(50)).toBeNull();
      guard.armed = true;
      expect(guard.check(50)).toEqual({ fault: "not a number" });
      guard.healed(real, "interface");
      expect((guard.check(0.01) as FaultWord).report).toMatchObject({ where: "interface", seen: true });
    });
  });
});

/** The engine, unlocked: the world's context and the interface's. */
function engine(): { core: AudioCore; world: FakeAudioContext; face: FakeAudioContext; heard: FaultWord[] } {
  const core = new AudioCore();
  core.unlock();
  const heard: FaultWord[] = [];
  core.onFault = (word) => heard.push(word);
  return { core, world: FakeAudioContext.made[0]!, face: FakeAudioContext.made[1]!, heard };
}

const gainOf = (node: unknown): number => (node as { gain: { value: number } }).gain.value;
const PLACED = { delay: 0, gain: 1, cutoff: 18000, pan: 0, distance: 0, muffled: false };

describe("the engine heals a faulty master chain", () => {
  test("the mix that carried the fault is cut, the chain made anew, the volumes kept — and nothing is made while all is well", async () => {
    await withFakeAudio(() => {
      // Arrange: an engine at the player's volumes, a voice sounding.
      const { core, world, heard } = engine();
      core.setVolumes({ master: 0.5, sfx: 0.4, ambience: 0.25 });
      const idle = world.census().live;
      expect(core.channel("shot", PLACED, { reverb: 0.3, dur: 2 })).not.toBeNull();
      const made = world.nodes.length;
      for (let f = 0; f < 600; f++) {
        world.advance(1 / 60);
        expect(core.watch()).toBe(false);
      }
      expect(world.nodes.length).toBe(made);
      const old = { sfx: core.sfx as unknown as FakeNode, ambience: core.ambience as unknown as FakeNode, end: core.chain.output as unknown as FakeNode, taps: tapsOf(core) };
      expect(reaches(old.sfx, world.destination)).toBe(true);

      // Act: the chain gives out what is no number.
      old.taps.post.signal = Number.NaN;
      world.advance(STEP);
      const healed = core.watch();

      // Assert: healed at once.
      expect(healed).toBe(true);
      expect(core.guarded.restarts).toBe(1);
      // The mix: off the output with its voices, a fresh one at the same volumes.
      expect(reaches(old.sfx, world.destination)).toBe(false);
      expect(reaches(old.ambience, world.destination)).toBe(false);
      expect(core.budget.active(world.currentTime)).toBe(0);
      expect([gainOf(core.sfx), gainOf(core.ambience), gainOf(core.chain.input)]).toEqual([0.4, 0.25, 0.5 * 0.8]);
      expect(reaches(core.sfx as unknown as FakeNode, world.destination)).toBe(true);
      // The chain: the old one off the output, another in its place, the guard on the new one.
      expect(old.end.outputs.size).toBe(0);
      expect(core.chain.output).not.toBe(old.end);
      expect(tapsOf(core).post).not.toBe(old.taps.post);
      expect(world.census().live).toBe(idle);

      // The reading after names it (nothing of the cut mix carried it: the post bus), and the game hears of it once.
      expect(heard).toHaveLength(0);
      world.advance(STEP);
      expect(core.watch()).toBe(false);
      expect(heard).toHaveLength(1);
      expect(heard[0]).toMatchObject({ announce: true, silence: null, report: { kind: "not a number", where: "post", seen: false } });
      // The mix that was cut is let go: nothing listens to it.
      expect(analysersOn(old.sfx)).toHaveLength(0);
      for (let f = 0; f < 120; f++) {
        world.advance(1 / 60);
        expect(core.watch()).toBe(false);
      }
      expect(core.guarded).toMatchObject({ restarts: 1, first: { where: "post" } });
    });
  });

  test("a second fault later is healed and counted, and not said again; a bus that keeps failing is left out of the mix until the next match", async () => {
    await withFakeAudio(() => {
      // Arrange
      const { core, world, heard } = engine();
      /** A fault the ambience bus of the mix in play still carries when it is looked at. */
      const fault = (): void => {
        const ambience = core.ambience as unknown as FakeNode;
        tapsOf(core).pre.signal = Number.NaN;
        world.advance(STEP);
        expect(core.watch()).toBe(true);
        analysersOn(ambience)[0]!.signal = Number.NaN;
        world.advance(STEP);
        expect(core.watch()).toBe(false);
      };

      // Act + Assert
      fault();
      fault();
      expect(heard.map((w) => [w.announce, w.silence, w.report.where])).toEqual([[true, null, "ambience"], [false, null, "ambience"]]);
      expect(reaches(core.ambience as unknown as FakeNode, world.destination)).toBe(true);
      // The third within half a minute: the ambience is left out of the mix, and stays out of the next one made by a heal.
      fault();
      expect(heard[2]).toMatchObject({ announce: false, silence: "ambience" });
      expect(core.guarded).toMatchObject({ restarts: 3, silenced: ["ambience"] });
      expect(reaches(core.ambience as unknown as FakeNode, world.destination)).toBe(false);
      expect(reaches(core.sfx as unknown as FakeNode, world.destination)).toBe(true);
      tapsOf(core).post.signal = Number.NaN;
      world.advance(STEP);
      expect(core.watch()).toBe(true);
      expect(reaches(core.ambience as unknown as FakeNode, world.destination)).toBe(false);
      // Another match's mix has it back.
      core.cut();
      expect(core.guarded.silenced).toEqual([]);
      expect(reaches(core.ambience as unknown as FakeNode, world.destination)).toBe(true);
    });
  });

  test("held still it judges nothing; an engine made without a guard has no tap, and one rendering offline never heals", async () => {
    await withFakeAudio(async () => {
      const { core, world } = engine();
      tapsOf(core).post.signal = Number.NaN;
      core.hold(true);
      await world.settled();
      world.advance(1);
      expect(core.watch()).toBe(false);
      core.hold(false);
      await world.settled();
      expect(core.watch()).toBe(true);

      // Without a guard: not a node of it.
      const bare = new AudioCore({ guard: false });
      const guarded = new AudioCore();
      const [a, b] = [new FakeAudioContext(), new FakeAudioContext()];
      bare.useContext(a as unknown as BaseAudioContext);
      guarded.useContext(b as unknown as BaseAudioContext);
      expect(a.nodes.filter((n) => n.kind === "Analyser")).toHaveLength(0);
      expect(b.nodes.length - a.nodes.length).toBe(2);
      b.advance(1);
      expect(bare.watch()).toBe(false);
    });
    // Offline (tools/render-sounds.ts): the taps are there, and nobody is healed for.
    const { core, ctx } = fakeCore();
    const taps = ctx.nodes.filter((n) => n.kind === "analyser");
    expect(taps).toHaveLength(2);
    for (const tap of taps) tap.signal = Number.NaN;
    ctx.currentTime = 5;
    expect(core.watch()).toBe(false);
    expect(core.guarded.restarts).toBe(0);
  });

  test("the interface's own chain is guarded by the same guard: its limiter is made anew, and what the menus play is heard again", async () => {
    await withFakeAudio(() => {
      // Arrange
      const { core, world, face, heard } = engine();
      const old = { ui: core.ui as unknown as FakeNode, limiter: face.nodes.find((n) => n.kind === "DynamicsCompressor")! };
      expect(reaches(old.ui, face.destination)).toBe(true);
      const worldNodes = world.nodes.length;

      // Act: the interface's limiter was handed what is no number.
      tapsOf((core as unknown as { face: unknown }).face).post.signal = Number.NaN;
      face.advance(STEP);
      // (Not the world's fault: its mix is not cut.)
      expect(core.watch()).toBe(false);
      face.advance(STEP);
      core.watch();

      // Assert
      expect(old.limiter.outputs.size).toBe(0);
      expect(reaches(old.ui, face.destination)).toBe(false);
      expect(core.ui).not.toBe(old.ui);
      expect(reaches(core.ui as unknown as FakeNode, face.destination)).toBe(true);
      expect(heard).toHaveLength(1);
      expect(heard[0]).toMatchObject({ announce: true, report: { where: "interface", seen: true } });
      expect(core.guarded.restarts).toBe(1);
      expect(world.nodes.length).toBe(worldNodes);
    });
  });
});

const QUIET = { map: mapById("test-yard"), bots: [0, 0] as const, settings: { botsAi: false, weather: "storm" as const, weatherIntensity: 1 } };
const stats = (): AudioStats => (DEBUG_EXT.audio!.stats as () => AudioStats)();

describe("the director starts the beds again", () => {
  test("after a heal the ambience and the rain sound through the fresh mix, the old ones are let go, and the stats say what happened", async () => {
    await withFakeAudio(() => {
      // Arrange: a match in a storm, its beds up.
      const { core, world } = engine();
      const { game } = games.make({ ...QUIET, audio: core });
      const frames = (seconds: number): void => {
        for (let i = 0; i < seconds * 30; i++) {
          world.advance(1 / 30);
          game.advance(1 / 30, false);
        }
      };
      frames(3);
      const before = world.census();
      expect(stats()).toMatchObject({ ambience: true, restarts: 0, fault: null, silenced: [] });
      expect(before.endless).toBeGreaterThan(8);
      const old = core.ambience as unknown as FakeNode;

      // Act: the chain is poisoned; a second of frames.
      tapsOf(core).post.signal = Number.NaN;
      frames(1);

      // Assert: restarted, named, and the beds are back — as many as before, none of them the old ones'.
      expect(stats()).toMatchObject({ ambience: true, restarts: 1, fault: { kind: "not a number", where: "post" }, lastFault: { where: "post" } });
      expect(core.ambience).not.toBe(old);
      expect(reaches(old, world.destination)).toBe(false);
      frames(2);
      // (Every bed loops until it is stopped: the old ones were, and as many play again.)
      expect(world.census().endless).toBe(before.endless);
      // A sound played afterwards reaches the output.
      const made = world.nodes.length;
      expect((DEBUG_EXT.audio!.play as (name: string) => boolean)("shot-carbine")).toBe(true);
      expect(world.nodes.slice(made).some((n) => n.startedAt !== undefined && reaches(n, world.destination))).toBe(true);
    });
  });
});

describe("the notice that the sound was restarted", () => {
  test("says what broke in the player's words, asks for a report, and the log's line has what a report needs", () => {
    const r: FaultReport = { kind: "runaway", where: "ambience", seen: true, points: ["ambience", "dry"], at: 73.25, handed: { peak: 4.2e11, bad: 0 }, gave: { peak: 0.99, bad: 0 } };
    expect(soundNotice(r)).toEqual({ title: "The sound was restarted", text: "A fault in the ambience stopped it for a moment.", hint: "Please report it. Details in the console", key: "`" });
    expect(faultLine(r)).toBe("The sound was restarted: a level out of all bounds on the ambience bus, 73.3 s into the audio's clock (the master chain was handed peak 4.2e+11; it gave out peak 0.99; faulty in the mix that was cut: ambience, dry). Please report it.");
    expect(faultLine({ ...r, kind: "not a number", where: "effects", seen: false, points: ["shelf", "dry"], handed: { peak: 0.31, bad: 0 }, gave: { peak: 0, bad: 512 } })).toBe(
      "The sound was restarted: a sample that is not a number on the effects bus (it had passed: named by what the filters after the buses still held), 73.3 s into the audio's clock (the master chain was handed peak 0.31; it gave out peak 0.00, 512 samples no number; faulty in the mix that was cut: shelf, dry). Please report it.",
    );
    expect(faultLine({ ...r, where: "post", seen: false, points: [] })).toContain("faulty in the mix that was cut: nothing)");
    expect(faultLine({ ...r, where: "interface", points: [] })).toBe("The sound was restarted: a level out of all bounds on the interface's chain, 73.3 s into the audio's clock (the master chain was handed peak 4.2e+11; it gave out peak 0.99). Please report it.");
    expect(silencedLine("ambience")).toBe("The ambience failed 3 times within 30 s: left silent until the match ends.");
  });

  test("is shown once and logged once, whatever follows; a bus left out gets its own line", () => {
    // Arrange
    const shown: Toast[] = [];
    const lines: string[] = [];
    const notice = new SoundNotice(() => ({ show: (t) => void shown.push(t) }), { warn: (text, tag) => void lines.push(`${tag}: ${text}`) });
    const book = new FaultBook();

    // Act: three faults on the ambience within seconds, then another on the effects.
    for (const at of [5, 7, 9]) notice.hear(book.record(report("ambience", at)));
    notice.hear(book.record(report("effects", 60)));

    // Assert
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ title: "The sound was restarted", alarm: true, seconds: SOUND_NOTICE_SECONDS });
    expect(notice.last?.text).toBe("A fault in the ambience stopped it for a moment.");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toStartWith("Sound: The sound was restarted: a sample that is not a number on the ambience bus, 5.0 s");
    expect(lines[1]).toBe("Sound: The ambience failed 3 times within 30 s: left silent until the match ends.");
  });
});

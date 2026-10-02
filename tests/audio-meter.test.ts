/**
 * The meter on the game's sound (audio/meter.ts: `__scrim.ext.audio.meter()`, for the shot harness's `sound-guard`
 * scenario and the desktop app's sound check) and the fault a test run plays into the mix (`playFault`). Over the
 * fake context that keeps the graph (tests/fake-audio.ts), whose analysers read what a test tells them to.
 */
import { describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import { GUARD } from "../src/audio/guard";
import { METER_TAPS, meterOf, playFault } from "../src/audio/meter";
import { FakeAudioContext, withFakeAudio, type FakeNode } from "./fake-audio";

/** The meter's own taps on a node (its windows are longer than the guard's: the guard's taps are on two of the same nodes). */
const metersOn = (node: unknown): FakeNode[] => [...(node as FakeNode).outputs].filter((n) => n.kind === "Analyser" && (n as unknown as { fftSize: number }).fftSize !== GUARD.window);
const meters = (ctx: FakeAudioContext): FakeNode[] => ctx.nodes.filter((n) => n.kind === "Analyser" && (n as unknown as { fftSize: number }).fftSize !== GUARD.window);

function engine(): { core: AudioCore; world: FakeAudioContext } {
  const core = new AudioCore();
  core.unlock();
  return { core, world: FakeAudioContext.made[0]! };
}

describe("the meter on the game's sound", () => {
  test("listens to the four buses and the chain's two ends, phase by phase — and is not in the graph before it starts or after it stops", async () => {
    await withFakeAudio(() => {
      // Arrange
      const { core, world } = engine();
      const meter = meterOf(core);
      expect(meterOf(core)).toBe(meter);
      expect(meters(world)).toHaveLength(0);

      // Act: started, and read three times in a first phase.
      expect(meter.start("clear")).toBe(true);
      meter.read();
      expect(meters(world)).toHaveLength(METER_TAPS.length);
      const points = { ambience: core.ambience, effects: core.sfx, reverb: core.reverbIn, post: core.post, handed: core.chain.input, gave: core.chain.output };
      for (const tap of METER_TAPS) expect({ tap, taps: metersOn(points[tap]).length }).toEqual({ tap, taps: 1 });
      metersOn(core.sfx)[0]!.signal = 0.5;
      metersOn(core.ambience)[0]!.signal = -0.25;
      meter.read();
      meter.read();
      // A second phase: the chain gives out what is no number.
      world.advance(2);
      meter.mark("rain");
      metersOn(core.chain.output)[0]!.signal = Number.NaN;
      meter.read();
      const report = meter.report();

      // Assert
      expect(report).toMatchObject({ rate: world.sampleRate, state: "running", guard: { restarts: 0 } });
      expect(report.phases.map((p) => [p.name, p.readings, p.held])).toEqual([["clear", 3, 0], ["rain", 1, 0]]);
      const [clear, rain] = report.phases as [(typeof report.phases)[number], (typeof report.phases)[number]];
      expect(clear.taps.effects.peak).toBe(0.5);
      // (Two of its three readings carried the level: the mean square over the three.)
      expect(clear.taps.effects.rms).toBeCloseTo(Math.sqrt((2 * 0.25) / 3), 9);
      expect(clear.taps.ambience.peak).toBe(0.25);
      expect(clear.taps.gave).toEqual({ peak: 0, rms: 0, bad: 0, badReadings: 0, firstBad: -1 });
      expect([clear.clockFrom, clear.clockTo, rain.clockFrom]).toEqual([0, 2, 2]);
      expect(rain.taps.gave).toMatchObject({ peak: 0, badReadings: 1 });
      expect(rain.taps.gave.bad).toBeGreaterThan(1000);
      expect(rain.taps.gave.firstBad).toBeGreaterThanOrEqual(0);
      expect(rain.taps.effects.peak).toBe(0.5);

      // Stopped: nothing of it listens any more, and what it measured stays.
      meter.stop();
      for (const tap of METER_TAPS) expect(metersOn(points[tap])).toHaveLength(0);
      expect(meter.running).toBe(false);
      expect(meter.report().phases).toHaveLength(2);
    });
  });

  test("its taps follow a mix that was cut and a chain made anew, and a held world is counted, not measured", async () => {
    await withFakeAudio(async () => {
      // Arrange
      const { core, world } = engine();
      const meter = meterOf(core);
      meter.start();
      meter.read();
      const old = { sfx: core.sfx, end: core.chain.output };

      // Act + Assert: a match ends.
      core.cut();
      meter.read();
      expect([metersOn(old.sfx).length, metersOn(core.sfx).length, metersOn(core.ambience).length]).toEqual([0, 1, 1]);
      // The guard heals a faulty chain: the tap on the master, which lost every listener, is hung again.
      (core as unknown as { guard: { post: FakeNode } }).guard.post.signal = Number.NaN;
      world.advance(GUARD.period + 0.01);
      expect(core.watch()).toBe(true);
      meter.read();
      expect([metersOn(old.end).length, metersOn(core.chain.output).length, metersOn(core.chain.input).length, metersOn(core.post).length]).toEqual([0, 1, 1, 1]);
      expect(meter.report().guard.restarts).toBe(1);
      // Paused: the taps hold their last window.
      const readings = meter.report().phases[0]!.readings;
      core.hold(true);
      await world.settled();
      meter.read();
      meter.read();
      expect(meter.report().phases[0]).toMatchObject({ readings, held: 2 });
      meter.stop();
      expect(meters(world).every((n) => world.nodes.every((from) => !from.outputs.has(n)))).toBe(true);
    });
  });

  test("a bus the guard leaves out of the mix is still listened to: its way into the mix is taken, not the meter off it", async () => {
    await withFakeAudio(() => {
      // Arrange
      const { core, world } = engine();
      const meter = meterOf(core);
      meter.start();
      const taps = (): { pre: FakeNode } => (core as unknown as { guard: { pre: FakeNode } }).guard;
      const reaches = (from: FakeNode, to: FakeNode, seen = new Set<FakeNode>()): boolean => from === to || (!seen.has(from) && (seen.add(from), [...from.outputs].some((n) => reaches(n, to, seen))));

      // Act: the ambience carries a fault three times running (the mix that was cut is looked at with its bus still faulty).
      for (let strike = 0; strike < 3; strike++) {
        const faulty = core.ambience as unknown as FakeNode;
        taps().pre.signal = Number.NaN;
        world.advance(GUARD.period + 0.01);
        expect(core.watch()).toBe(true);
        meter.read();
        [...faulty.outputs].find((n) => n.kind === "Analyser" && (n as unknown as { fftSize: number }).fftSize === GUARD.window)!.signal = Number.NaN;
        world.advance(GUARD.period + 0.01);
        expect(core.watch()).toBe(false);
      }

      // Assert: out of the mix, and the meter still on it.
      const bus = core.ambience as unknown as FakeNode;
      expect(core.guarded.silenced).toEqual(["ambience"]);
      expect(reaches(bus, world.destination)).toBe(false);
      expect(metersOn(bus)).toHaveLength(1);
      meter.stop();
    });
  });

  test("the fault a test run plays is a buffer of infinities into the bus it names; nothing while the engine cannot sound", async () => {
    await withFakeAudio(() => {
      const idle = new AudioCore();
      expect(playFault(idle, "effects")).toBe(false);
      const { core, world } = engine();
      for (const [bus, node] of [["ambience", core.ambience], ["effects", core.sfx], ["reverb", core.reverbIn], ["post", core.post]] as const) {
        // Act
        const made = world.nodes.length;
        expect(playFault(core, bus, 0.05)).toBe(true);

        // Assert: one source, started, feeding that bus alone; every sample an infinity.
        const [src, ...rest] = world.nodes.slice(made);
        expect(rest).toHaveLength(0);
        expect([src!.kind, src!.startedAt !== undefined, [...src!.outputs]]).toEqual(["BufferSource", true, [node as unknown as FakeNode]]);
        const data = (src as unknown as { buffer: { getChannelData(c: number): Float32Array } }).buffer.getChannelData(0);
        expect(data.length).toBe(world.sampleRate * 0.05);
        expect([...data].every((v, i) => v === (i % 2 === 0 ? Infinity : -Infinity))).toBe(true);
      }
    });
  });
});

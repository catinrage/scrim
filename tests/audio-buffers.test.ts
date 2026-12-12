import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { loopLength, loopsWhole, makeLoop, makeImpulse, makeNoise, softClipCurve } from "../src/audio/buffers";
import { makeRainTexture } from "../src/audio/weather-sound";

describe("soft clipper curve", () => {
  const curve = softClipCurve(0.85, 0.99);
  const at = (x: number) => curve[Math.round(((x + 1) / 2) * (curve.length - 1))]!;

  test("leaves everything under the knee untouched", () => {
    for (const x of [-0.85, -0.5, 0, 0.3, 0.84]) expect(at(x)).toBeCloseTo(x, 3);
  });

  test("rounds off above it, rising all the way, and never reaches full scale", () => {
    for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeGreaterThan(curve[i - 1]!);
    expect(at(1)).toBeLessThan(0.99);
    expect(at(1)).toBeGreaterThan(0.95);
    expect(at(-1)).toBeCloseTo(-at(1), 6);
    expect(at(0.95)).toBeLessThan(0.95);
  });
});

/**
 * A looped buffer whose duration, taken back to frames, comes to more than the frames it has is played one frame past
 * its end as it wraps by the desktop app's browser (Chromium 152): the filter after it then hears its own output and
 * runs away — full scale within a second, then not a number, and the world's sound is gone until the page reloads.
 * The rain's texture was one: 2.7 s at 48 kHz is 129600 frames, and 129600 / 48000 * 48000 is 129600.00000000001.
 */
describe("a looped buffer's length", () => {
  const RATES = [8000, 11025, 16000, 22050, 32000, 44100, 48000, 88200, 96000, 176400, 192000, 384000];
  const fake = (sampleRate: number): BaseAudioContext =>
    ({
      sampleRate,
      createBuffer: (channels: number, length: number, rate: number) => {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: (c: number) => data[c]! };
      },
    }) as unknown as BaseAudioContext;

  test("the rain's first texture was not one that loops whole", () => {
    // Arrange: 2.7 s at the rate of the owner's sound card.
    const frames = Math.floor(2.7 * 48000);

    // Act + Assert
    expect(frames).toBe(129600);
    expect(loopsWhole(frames, 48000)).toBe(false);
    expect(loopLength(48000, 2.7)).toBe(129601);
  });

  test("is one that loops whole, at every rate and for every length asked", () => {
    for (const rate of RATES) {
      for (let tenths = 1; tenths <= 60; tenths++) {
        const frames = loopLength(rate, tenths / 10);
        expect(loopsWhole(frames, rate)).toBe(true);
      }
    }
  });

  test("is the length asked for where that loops whole, and never more than a few frames longer", () => {
    for (const rate of RATES) {
      for (let tenths = 1; tenths <= 60; tenths++) {
        const asked = Math.floor((tenths / 10) * rate);
        const frames = loopLength(rate, tenths / 10);
        expect(frames).toBeGreaterThanOrEqual(asked);
        expect(frames - asked).toBeLessThanOrEqual(8);
        if (loopsWhole(asked, rate)) expect(frames).toBe(asked);
      }
    }
  });

  test("synthesized engine traces keep all samples and wrap on a whole frame", () => {
    for (const rate of RATES) {
      for (const length of [8192, 32768, 65536, 129600]) {
        const samples = new Float32Array(length);
        samples[length - 1] = 0.5;
        const buffer = makeLoop(fake(rate), samples);
        expect(loopsWhole(buffer.length, rate)).toBe(true);
        expect(buffer.getChannelData(0)[length - 1]).toBe(0.5);
      }
    }
  });

  test("the noise, the reverb's impulse and the rain's texture are of such a length at every rate", () => {
    for (const rate of RATES) {
      const ctx = fake(rate);
      for (const buffer of [makeNoise(ctx, false), makeNoise(ctx, true), makeImpulse(ctx, 1.9), makeRainTexture(ctx, 2.7, 20)]) {
        expect(loopsWhole(buffer.length, rate)).toBe(true);
      }
      expect(makeNoise(ctx, false).length).toBe(rate * 3);
    }
  });

  test("every buffer the audio makes takes its length from loopLength", async () => {
    // Arrange: the files that may make a buffer; a new one is added here once its lengths come from loopLength.
    const MAKERS = ["src/audio/buffers.ts", "src/audio/weather-sound.ts"];
    const root = `${import.meta.dir}/..`;
    const made = (text: string): number => text.split("createBuffer(").length - 1;
    const measured = (text: string): number => text.split("loopLength(").length - 1;

    // Act
    const files = (await Array.fromAsync(new Glob("src/audio/**/*.ts").scan(root))).map((f) => f.replaceAll("\\", "/"));
    const makers: string[] = [];
    for (const file of files) {
      const text = await Bun.file(`${root}/${file}`).text();
      if (made(text) > 0) makers.push(file);
      // (buffers.ts defines loopLength: its own mention is not a use.)
      if (MAKERS.includes(file)) expect(measured(text) - (file.endsWith("buffers.ts") ? 1 : 0)).toBeGreaterThanOrEqual(made(text));
    }

    // Assert
    expect(files.length).toBeGreaterThan(20);
    expect(makers.sort()).toEqual([...MAKERS].sort());
  });

  test("no looped source is given a loop point, and no audio buffer is made outside src/audio", async () => {
    // Arrange: a loop's start or end is a time, and one that does not land on a frame is the same fault as a buffer
    // that does not loop whole (a random spot in a loop is where the source starts: `start(at, offset)`). An audio
    // buffer takes arguments (`createBuffer(channels, length, rate)`); WebGL's `createBuffer()` takes none.
    const root = `${import.meta.dir}/..`;
    const loopPoint = /\.loop(Start|End)\b/;
    const audioBuffer = /createBuffer\(\s*[^)\s]|new AudioBuffer\(/;

    // Act
    const pointed: string[] = [];
    const strays: string[] = [];
    let sources = 0;
    for await (const raw of new Glob("src/**/*.ts").scan(root)) {
      const file = raw.replaceAll("\\", "/");
      const code = (await Bun.file(`${root}/${file}`).text()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      if (loopPoint.test(code)) pointed.push(file);
      if (audioBuffer.test(code) && !file.startsWith("src/audio/")) strays.push(file);
      if (code.includes(".loop = true")) sources++;
    }

    // Assert
    expect(sources).toBeGreaterThanOrEqual(10);
    expect(pointed).toEqual([]);
    expect(strays).toEqual([]);
  });
});

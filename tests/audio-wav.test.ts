import { describe, expect, test } from "bun:test";
import { encodeWav, levels } from "../src/audio/wav";

describe("WAV encoding (offline renders)", () => {
  test("a valid 16-bit stereo PCM header and interleaved samples", () => {
    const l = new Float32Array([0, 0.5, -1, 1]);
    const r = new Float32Array([0, -0.5, 1, 2]);
    const wav = encodeWav([l, r], 48000);
    const v = new DataView(wav.buffer);
    const text = (at: number, n: number) => String.fromCharCode(...wav.slice(at, at + n));
    expect(text(0, 4)).toBe("RIFF");
    expect(text(8, 4)).toBe("WAVE");
    expect(text(36, 4)).toBe("data");
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(4 * 2 * 2);
    expect(wav.length).toBe(44 + 16);
    const s = (i: number) => v.getInt16(44 + i * 2, true);
    expect([s(0), s(1), s(2), s(3)]).toEqual([0, 0, 16384, -16384]);
    expect([s(4), s(5), s(6), s(7)]).toEqual([-32768, 32767, 32767, 32767]); // clamped
  });

  test("levels: peak, rms, clipping and where the sound dies away", () => {
    const sr = 1000;
    const ch = new Float32Array(1000);
    for (let i = 0; i < 300; i++) ch[i] = 0.5 * Math.sin(i);
    ch[10] = 1.2;
    const lv = levels([ch], sr);
    expect(lv.peak).toBeCloseTo(1.2, 5);
    expect(lv.clipped).toBe(1);
    expect(lv.length).toBeGreaterThan(0.25);
    expect(lv.length).toBeLessThan(0.31);
    expect(lv.rms).toBeGreaterThan(0);
    expect(levels([new Float32Array(10)], sr)).toEqual({ peak: 0, rms: 0, clipped: 0, length: 0 });
  });
});

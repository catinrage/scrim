/**
 * WAV encoding and level measurement for offline-rendered sounds
 * (tools/render-sounds.ts): 16-bit PCM, interleaved. Pure.
 */

export interface Levels {
  /** Largest absolute sample (1 = full scale). */
  peak: number;
  /** Root mean square over the whole sound. */
  rms: number;
  /** Samples at or beyond full scale. */
  clipped: number;
  /** Seconds until the sound falls below -60 dBFS for good. */
  length: number;
}

/** 16-bit PCM WAV of `channels` (all the same length). */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const n = channels[0]?.length ?? 0;
  const count = channels.length;
  const bytes = 44 + n * count * 2;
  const buf = new ArrayBuffer(bytes);
  const v = new DataView(buf);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  v.setUint32(4, bytes - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, count, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * count * 2, true);
  v.setUint16(32, count * 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, n * count * 2, true);
  let at = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < count; c++) {
      const s = Math.max(-1, Math.min(1, channels[c]![i]!));
      v.setInt16(at, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
      at += 2;
    }
  }
  return new Uint8Array(buf);
}

const SILENCE = 0.001;

export function levels(channels: readonly Float32Array[], sampleRate: number): Levels {
  let peak = 0;
  let sum = 0;
  let clipped = 0;
  let last = 0;
  let total = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]!);
      if (a > peak) peak = a;
      if (a >= 1) clipped++;
      if (a > SILENCE && i > last) last = i;
      sum += a * a;
    }
    total += ch.length;
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, total)), clipped, length: last / sampleRate };
}

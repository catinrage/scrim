/**
 * The game's reload clips laid end to end, a little silence between, in one mono mp3 (tools/reload-sfx/prepare.ts):
 * one file to fetch and decode. Where each clip lies is measured on the samples before encoding; decoded back, the
 * clips are looked for where the index says (the encoder's delay is in the file's gapless header, which a decoder
 * honours: the drift should be none).
 */
import { unlink } from "node:fs/promises";

/** Silence before every clip (s): a decoder that is off by a little never plays one clip's end into another's start. */
export const SPRITE_GAP = 0.12;
/** LAME's variable rate: about 70 kb/s for mono — transparent for foley this short. */
const QUALITY = "4";

export interface Packed {
  /** clip → [start, duration] (s) in the sprite. */
  readonly index: Record<string, readonly [number, number]>;
  readonly seconds: number;
  readonly bytes: number;
  /** The median lag (samples) of the clips decoded back from where the index says (a rattle may match itself a little off). */
  readonly drift: number;
  /** Seconds to the first sample over FIRST_LEVEL, decoded back: a decoder that keeps the encoder's delay finds it later (src/audio/samples.ts). */
  readonly first: number;
}

/** What marks the sprite's first sound for a decoder to find (src/audio/samples.ts measures its own shift by it). */
export const FIRST_LEVEL = 0.02;

const r6 = (x: number): number => Math.round(x * 1e6) / 1e6;

/** The lag (samples, within ±`span`) at which `got` best matches `want` placed at `at`. */
function lagOf(got: Float32Array, want: Float32Array, at: number, span = 300): number {
  const n = Math.min(want.length, 8192);
  let best = 0;
  let bestScore = -Infinity;
  for (let lag = -span; lag <= span; lag++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += (got[at + lag + i] ?? 0) * want[i]!;
    if (s > bestScore) {
      bestScore = s;
      best = lag;
    }
  }
  return best;
}

export async function packSounds(clips: ReadonlyMap<string, Float32Array>, rate: number, out: string, scratch: string): Promise<Packed> {
  const gap = Math.round(SPRITE_GAP * rate);
  const total = [...clips.values()].reduce((n, c) => n + gap + c.length, gap);
  const pcm = new Float32Array(total);
  const index: Record<string, readonly [number, number]> = {};
  const starts = new Map<string, number>();
  let at = gap;
  for (const [id, clip] of clips) {
    pcm.set(clip, at);
    index[id] = [r6(at / rate), r6(clip.length / rate)];
    starts.set(id, at);
    at += clip.length + gap;
  }
  await Bun.write(scratch, pcm);
  const enc = Bun.spawnSync(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", scratch, "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", QUALITY, out]);
  await unlink(scratch);
  if (enc.exitCode !== 0) throw new Error(`ffmpeg could not encode ${out}: ${enc.stderr.toString()}`);
  const dec = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", out, "-f", "f32le", "-"]);
  const back = new Float32Array(dec.stdout.buffer.slice(dec.stdout.byteOffset, dec.stdout.byteOffset + dec.stdout.byteLength));
  const lags = [...clips].map(([id, clip]) => lagOf(back, clip, starts.get(id)!)).sort((a, b) => a - b);
  const first = back.findIndex((v) => Math.abs(v) > FIRST_LEVEL);
  return { index, seconds: total / rate, bytes: Bun.file(out).size, drift: lags[lags.length >> 1] ?? 0, first: r6(first / rate) };
}

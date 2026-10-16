/**
 * A chosen take made into a game clip (pure: tests/reload-sfx-analyse.test.ts): cut to start on its sound — the
 * transient at 0 — and to end where it has died away (at most LONGEST), faded at both ends, then brought to one level
 * with the others: the same loudness over its sound, its peak never above PEAK_CEILING.
 */
import { LEAD, LONGEST, uncut, type Measure } from "./analyse";

/** Kept before what a clip starts on (s), faded in: no first sample of it is cut. */
const PREROLL = 0.0015;
/** Kept after the sound dies (s), faded out over at most FADE. */
const TAIL = 0.04;
const FADE = 0.08;
/** One sound kept at least this long (s), whatever follows it in the take: a magazine's click and its clunk are one. */
const ONE_SOUND = 0.15;
/** One sound rings at most this far past its room (s; tools/reload-sfx/rooms.ts), and never less than SHORTEST in all. */
const PAST_ROOM = 0.15;
const SHORTEST = 0.25;

/** How long one sound is kept after its hit: to where it dies, or where a second event starts, within its room. */
const oneSound = (m: Measure, room: number): number => Math.min(m.active + TAIL, Math.max(m.first, ONE_SOUND), Math.max(room + PAST_ROOM, SHORTEST));

/** Loudness over a clip's sound (dBFS, RMS) and its peak's ceiling (dBFS). */
export const TARGET_RMS = -20;
export const PEAK_CEILING = -1;

const fromDb = (d: number): number => 10 ** (d / 20);

/**
 * The take cut and faded (`m`: its measure): from just before its hit — no more than LEAD of what comes before it
 * kept, faded in —, or, a texture, from where its sound starts; to where it dies away, or — one sound, not a texture
 * — where a second event of it would start, and not far past its `room` (s before the next sound of its reload).
 */
export function cut(take: Float32Array, rate: number, m: Measure, textured: boolean, room = LONGEST): Float32Array {
  const pcm = uncut(take, rate);
  const lead = textured ? m.hit - m.onset : Math.min(m.hit - m.onset, LEAD);
  const start = m.hit - lead - PREROLL;
  const from = Math.max(0, Math.round(start * rate));
  const to = Math.min(pcm.length, from + Math.round(Math.min(m.hit - start + (textured ? m.active + TAIL : oneSound(m, room)), LONGEST) * rate));
  const out = Float32Array.from(pcm.subarray(from, to));
  const fadeIn = Math.min(out.length, Math.round((PREROLL + (textured ? 0 : lead * 0.8)) * rate));
  for (let i = 0; i < fadeIn; i++) out[i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn);
  const fadeOut = Math.min(Math.round(FADE * rate), Math.floor(out.length / 4));
  for (let i = 0; i < fadeOut; i++) out[out.length - 1 - i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeOut);
  return out;
}

/** The gain that brings `pcm` to TARGET_RMS over its loud part, its peak held under PEAK_CEILING. */
export function levelGain(pcm: Float32Array): number {
  let peak = 0;
  for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  if (peak <= 0) return 1;
  // The RMS of what is within 30 dB of the peak: the sound, not the silence round it.
  const floor = peak * fromDb(-30);
  let sum = 0;
  let n = 0;
  for (const v of pcm) {
    if (Math.abs(v) < floor) continue;
    sum += v * v;
    n++;
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  return Math.min(fromDb(TARGET_RMS) / rms, fromDb(PEAK_CEILING) / peak);
}

/** `pcm` times `gain`, new. */
export const scaled = (pcm: Float32Array, gain: number): Float32Array => pcm.map((v) => v * gain);

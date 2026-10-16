/**
 * Measuring a generated take (mono float PCM) to choose between two (tools/reload-sfx/prepare.ts): where its sound
 * starts, how sharp its first transient is, how many separate events it holds, where it dies away, and how loud its
 * noise floor is. Pure: tests/reload-sfx-analyse.test.ts.
 */

/** Envelope block (s): the peak of each. */
export const BLOCK = 0.001;
/** A transient rises from quiet to its hit this fast (s). */
export const SHARP = 0.03;
/** Sound kept before the hit (s): more than this of a take's lead-in is cut. */
export const LEAD = 0.01;
/** A textured take (a pour, a rattle, a rustle) may take this long. */
export const SOFT = 0.09;

export interface Measure {
  /** Seconds where any sound starts (the first block over the onset threshold). */
  readonly onset: number;
  /** Seconds where its transient is: the first block at HIT of the peak (what the clip is cut to start on). */
  readonly hit: number;
  /** Seconds the transient takes to rise: from the last quiet block (under QUIET of the peak) before `hit` to it. */
  readonly attack: number;
  /** Separate events from the hit on: loud stretches parted by a quiet gap. */
  readonly events: number;
  /** Seconds from the hit to where it dies under the tail threshold. */
  readonly active: number;
  /** Seconds from the hit to where a second event starts (the whole `active` when there is none). */
  readonly first: number;
  /** The noise floor under the peak (dB). */
  readonly noise: number;
  readonly peak: number;
}

/** The transient: this share of the peak; quiet before it: under this. */
export const HIT = 0.3;
const QUIET = 0.05;

/** The peak of every BLOCK of `pcm`. */
export function envelope(pcm: Float32Array, rate: number): Float32Array {
  const n = Math.max(1, Math.round(BLOCK * rate));
  const env = new Float32Array(Math.ceil(pcm.length / n));
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]!);
    const b = (i / n) | 0;
    if (a > env[b]!) env[b] = a;
  }
  return env;
}

const db = (x: number): number => 20 * Math.log10(Math.max(x, 1e-9));
const fromDb = (d: number): number => 10 ** (d / 20);

/** The `q` quantile of `xs` (0..1). */
function quantile(xs: Float32Array, q: number): number {
  const sorted = Float32Array.from(xs).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

/** A moving maximum over `w` blocks, centred. */
function smooth(env: Float32Array, w: number): Float32Array {
  const out = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) {
    let m = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(env.length - 1, i + w); j++) m = Math.max(m, env[j]!);
    out[i] = m;
  }
  return out;
}

/** Loud stretches (over `on` of the peak) parted by at least `gap` blocks under `off` of it: their starts (blocks). */
function eventStarts(env: Float32Array, peak: number, on = 0.35, off = 0.12, gap = 30): number[] {
  const starts: number[] = [];
  let inside = false;
  let quiet = 0;
  env.forEach((v, i) => {
    if (!inside && v >= on * peak) {
      starts.push(i);
      inside = true;
      quiet = 0;
    } else if (inside) {
      quiet = v < off * peak ? quiet + 1 : 0;
      if (quiet >= gap) inside = false;
    }
  });
  return starts;
}

/** The generated takes end on a click (their last few tens of ms): this much of a take's end is never heard. */
export const END_CUT = 0.06;

/** `pcm` without its last END_CUT. */
export const uncut = (pcm: Float32Array, rate: number): Float32Array => pcm.subarray(0, Math.max(1, pcm.length - Math.round(END_CUT * rate)));

/** Measure a take (its end click left out). */
export function measure(take: Float32Array, rate: number): Measure {
  const env = envelope(uncut(take, rate), rate);
  let peak = 0;
  for (const v of env) peak = Math.max(peak, v);
  const floor = quantile(env, 0.1);
  const start = Math.max(peak * fromDb(-36), floor * 4, 1e-4);
  const end = Math.max(peak * fromDb(-42), floor * 3, 1e-4);
  let onset = env.findIndex((v) => v > start);
  if (onset < 0) onset = 0;
  let hit = onset;
  while (hit < env.length - 1 && env[hit]! < peak * HIT) hit++;
  let rise = hit;
  while (rise > onset && env[rise - 1]! >= peak * QUIET) rise--;
  const starts = eventStarts(smooth(env.subarray(hit), 4), peak);
  let last = env.length - 1;
  while (last > hit && env[last]! <= end) last--;
  return {
    onset: onset * BLOCK,
    hit: hit * BLOCK,
    attack: (hit - rise) * BLOCK,
    events: starts.length,
    active: (last - hit + 1) * BLOCK,
    first: Math.min(last - hit + 1, (starts[1] ?? Infinity) - 6) * BLOCK,
    noise: db(floor) - db(peak),
    peak,
  };
}

/** What a take is judged against: its clip's room before the next event, and whether its sound is a texture. */
export interface Judge {
  readonly room: number;
  readonly textured: boolean;
}

export interface Verdict {
  /** Lower is better. */
  readonly penalty: number;
  /** What is wrong with it beyond a soft preference (a take with any is one to regenerate). */
  readonly faults: readonly string[];
  readonly notes: readonly string[];
}

/** Longest a clip may ring (s): it is cut and faded there. */
export const LONGEST = 1.5;

export function judge(m: Measure, j: Judge): Verdict {
  const faults: string[] = [];
  const notes: string[] = [];
  let penalty = 0;
  const sharp = j.textured ? SOFT : SHARP;
  if (m.attack > sharp) {
    faults.push(`soft attack ${(m.attack * 1000).toFixed(0)} ms`);
    penalty += 3 + m.attack;
  } else penalty += (m.attack / sharp) * 0.5;
  // Sound before the transient is cut off (the clip starts on its hit): a take with less of it lost is better.
  const lead = m.hit - m.onset;
  if (!j.textured && lead > LEAD) {
    penalty += Math.min(1, lead / 0.3);
    notes.push(`${(lead * 1000).toFixed(0)} ms before its hit cut`);
  }
  if (!j.textured && m.events > 1) {
    penalty += (m.events - 1) * 1.5;
    (m.events >= 3 ? faults : notes).push(`${m.events} events`);
  }
  if (m.active > j.room) {
    penalty += Math.min(1, (m.active - j.room) / Math.max(j.room, 0.1));
    notes.push(`rings ${m.active.toFixed(2)} s, room ${j.room.toFixed(2)} s`);
  }
  if (m.active > LONGEST + 0.4) faults.push(`too long ${m.active.toFixed(1)} s`);
  if (m.noise > -40) {
    penalty += (m.noise + 40) / 10;
    (m.noise > -28 ? faults : notes).push(`noise floor ${m.noise.toFixed(0)} dB`);
  }
  return { penalty, faults, notes };
}

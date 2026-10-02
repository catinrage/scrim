/**
 * A sound recipe heard without a sound card (not a test file itself): the recipe run over a core that only writes
 * down what it is asked to schedule — every noise burst and every tone, when, how loud, how long — so a test can say
 * a cue sounds (something is scheduled, nothing before its start, nothing that is not a number) and how long it rings.
 */
import { CUE_INFO, makeCue, type Cue, type CueName } from "../src/audio/cues";
import type { AudioCore } from "../src/audio/engine";
import { RECIPES, type OneShot } from "../src/audio/recipes";

/** One source a recipe scheduled. */
export interface Scheduled {
  readonly kind: "burst" | "tone";
  /** s after the cue's start. */
  readonly at: number;
  readonly gain: number;
  readonly decay: number;
  /** Its (first) frequency (Hz). */
  readonly freq: number;
}

const START = 10;

/** Everything cue `name` (with `fields`) schedules, in the order it asks. */
export function heard(name: CueName, fields: Partial<Cue> = {}): Scheduled[] {
  const out: Scheduled[] = [];
  const core = {
    burst(_out: unknown, t: number, o: { freq: number; attack?: number; decay: number; gain: number }) {
      out.push({ kind: "burst", at: t - START, gain: o.gain, decay: (o.attack ?? 0) + o.decay, freq: o.freq });
    },
    tone(_out: unknown, t: number, o: { f0: number; attack?: number; decay: number; gain: number }) {
      out.push({ kind: "tone", at: t - START, gain: o.gain, decay: (o.attack ?? 0) + o.decay, freq: o.f0 });
    },
    ring(o: unknown, t: number, f: number, partials: readonly number[], decay: number, gain: number) {
      partials.forEach((ratio, i) => core.tone(o, t, { f0: f * ratio, attack: 0.001, decay: decay / (1 + i * 0.6), gain: gain / (1 + i * 0.7) }));
    },
    click(o: unknown, t: number, freq: number, gain: number, decay = 0.012) {
      core.burst(o, t, { freq, attack: 0.0008, decay, gain });
    },
  };
  RECIPES[name as OneShot](core as unknown as AudioCore, {} as AudioNode, START, makeCue(name, 0, 0, fields));
  return out;
}

/** What a sound that is one must be: something scheduled, all of it numbers, none before its start, done within the cue's voice time. */
export function soundProblems(name: CueName, fields: Partial<Cue> = {}): string[] {
  const s = heard(name, fields);
  const problems: string[] = [];
  if (s.length === 0) problems.push("nothing is scheduled");
  for (const x of s) {
    if (![x.at, x.gain, x.decay, x.freq].every(Number.isFinite)) problems.push(`a ${x.kind} with a value that is no number`);
    if (x.at < -1e-9) problems.push(`a ${x.kind} ${x.at.toFixed(3)} s before the cue starts`);
    if (!(x.gain > 0)) problems.push(`a silent ${x.kind}`);
    if (!(x.freq > 15 && x.freq < 24000)) problems.push(`a ${x.kind} at ${x.freq} Hz`);
    if (x.at + x.decay > CUE_INFO[name].dur + 0.6) problems.push(`a ${x.kind} ringing ${(x.at + x.decay).toFixed(2)} s, past the cue's ${CUE_INFO[name].dur} s`);
  }
  return problems;
}

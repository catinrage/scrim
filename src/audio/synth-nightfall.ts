/**
 * Nightfall heard (sim/nightfall/; the handlers: audio/cues-nightfall.ts) — synthesized, as every sound in the game.
 *
 * - **hollow**, a sound of one of the Hollow, placed round the head where it is (CUE_INFO `around`), by variant —
 *   "shriek": one rising where it fell. Not a voice any more: a torn, rasping cry that leaps up out of a growl and
 *   falls apart — two hoarse reeds a quarter tone apart (they grind), a third off them a tritone below (the wrongness),
 *   breath torn through a throat at a scream's resonances but narrower, a wet rattle under it all, and a growl in the
 *   chest that outlasts the cry;
 *   "wake": one turning where it stood: a choked gasp drawn in, a jerk of the throat, then the shriek, a little shorter;
 *   "breath": one close by in the dark (audio/breath-sounds.ts): a slow, wet rasp drawn in, held, let out through the
 *   teeth with a growl in it — quiet; heard only near.
 * - **dread**, the night's stings, in the head (they say nothing of where), by variant —
 *   "wake": the Hollow wake — a deep blow felt more than heard, three low reeds a semitone apart swelling out of it,
 *   and far over them a thin high cry falling;
 *   "turn": someone has turned — a dull knock, two notes a tritone apart sagging, the sub under them;
 *   "turned": the local player has — the heart's double thump, a cluster sliding down, a thin whine left ringing;
 *   "dawn": dawn — a soft low swell, and four warm notes rising to the octave, the last held, first light's shimmer
 *   over it;
 *   "fallen": nobody is left — a cluster falling to the sub, and a cracked bell under it, left to ring;
 *   "night": another night begins — one low toll, its partials out of tune.
 *
 * Nothing loops and nothing glows: one-shots on the voices the cue table gives them.
 */
import type { AudioCore } from "./engine";
import type { Far } from "./night-bed";
import { between, wobble, type Recipe } from "./synth-kit";

/** The shriek: its start, where it leaps to, where it has fallen to (Hz), and how long its leap and fall take (s). */
export const HOLLOW_SHRIEK = { from: 330, top: 760, to: 260, leap: 0.09, fall: 0.85 } as const;
/** The stings' own level: under a shot, over a step. */
const STING = 0.85;
/** A breath's own level (it is heard only close by). */
const BREATH = 0.55;

/** A torn throat at `open` (its resonances scaled), for the length of one breath. */
function throat(c: AudioCore, out: AudioNode, at: number, open: number, attack: number, decay: number, level: number, w: number): void {
  for (const [freq, q, gain] of [
    [780, 6, 0.26],
    [1650, 9, 0.2],
    [2900, 11, 0.1],
  ] as const) {
    c.burst(out, at, { freq: freq * open * w, freq1: freq * open * 0.9 * w, q, attack, decay, gain: gain * level });
  }
}

/** The cry itself from `t`, scaled by `size` in length and `g` in level. */
function shriek(c: AudioCore, out: AudioNode, t: number, g: number, size: number): void {
  const w = wobble(0.06);
  const { from, top, to, leap } = HOLLOW_SHRIEK;
  const fall = HOLLOW_SHRIEK.fall * size;
  // Two hoarse reeds a quarter tone apart, a third a tritone under them: up out of the growl, then down and apart.
  const reeds = (at: number, f0: number, f1: number, glide: number, attack: number, decay: number, level: number): void => {
    c.tone(out, at, { type: "sawtooth", f0, f1, glide, attack, decay, gain: 0.085 * level * g, detune: -24 });
    c.tone(out, at, { type: "sawtooth", f0, f1, glide, attack, decay, gain: 0.085 * level * g, detune: 27 });
    c.tone(out, at, { type: "sawtooth", f0: f0 * 0.707, f1: f1 * 0.69, glide, attack, decay, gain: 0.05 * level * g });
    c.tone(out, at, { type: "square", f0: f0 * 2.02, f1: f1 * 1.9, glide, attack, decay: decay * 0.7, gain: 0.012 * level * g });
  };
  reeds(t, from * w, top * w, leap, 0.01, leap + 0.05, 1);
  throat(c, out, t, 0.9, 0.008, leap + 0.07, g, w);
  // The fall, in three ragged beats that each break off lower.
  const beats = 3;
  const step = fall / beats;
  for (let k = 0; k < beats; k++) {
    const f0 = top * Math.pow(to / top, k / beats) * w * between(0.97, 1.03);
    const f1 = top * Math.pow(to / top, (k + 1.4) / beats) * w;
    const level = 1 - 0.3 * k;
    reeds(t + leap * 0.6 + k * step, f0, f1, step * 1.5, k === 0 ? 0.02 : step * 0.35, step * 1.6, level);
    throat(c, out, t + leap * 0.6 + k * step, 1.15 - 0.25 * k, step * 0.3, step * 1.5, 0.85 * level * g, w);
  }
  // The rattle: a wet flutter of clicks all through it.
  const clicks = Math.round(14 * size);
  for (let k = 0; k < clicks; k++) c.click(out, t + 0.03 + k * (fall / clicks) * between(0.8, 1.2), between(1100, 2600), 0.07 * g * (1 - k / clicks), 0.006, 3);
  // The growl in the chest, outlasting the cry; the air torn with it.
  c.tone(out, t, { type: "sawtooth", f0: 86 * w, f1: 58 * w, glide: fall, attack: 0.03, decay: fall + 0.3, gain: 0.07 * g, detune: 12 });
  c.burst(out, t, { type: "lowpass", freq: 420, freq1: 160, q: 1.2, attack: 0.04, decay: fall + 0.25, gain: 0.22 * g, brown: true });
  c.burst(out, t, { type: "highpass", freq: 3600, freq1: 2200, q: 0.6, attack: 0.015, decay: 0.45 * size, gain: 0.1 * g });
}

/** A choked gasp drawn in, the throat catching at its end. */
function gasp(c: AudioCore, out: AudioNode, t: number, g: number): void {
  c.burst(out, t, { type: "bandpass", freq: 1300, freq1: 2300, q: 2.4, attack: 0.16, decay: 0.08, gain: 0.3 * g });
  c.burst(out, t, { type: "highpass", freq: 3000, q: 0.7, attack: 0.14, decay: 0.06, gain: 0.08 * g });
  c.click(out, t + 0.2, 900, 0.22 * g, 0.012, 2);
  c.tone(out, t + 0.2, { f0: 140, f1: 70, glide: 0.06, attack: 0.002, decay: 0.08, gain: 0.12 * g });
}

/** One slow, wet rasp: drawn in, held, let out through the teeth with a growl in it. */
function breath(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const w = wobble(0.12);
  const inhale = 0.55 * w;
  c.burst(out, t, { type: "bandpass", freq: 620 * w, freq1: 1050 * w, q: 3.2, attack: inhale * 0.8, decay: 0.12, gain: 0.32 * g });
  c.burst(out, t, { type: "bandpass", freq: 2100 * w, freq1: 2600 * w, q: 6, attack: inhale * 0.8, decay: 0.1, gain: 0.08 * g });
  const out0 = t + inhale + between(0.1, 0.22);
  c.burst(out, out0, { type: "bandpass", freq: 900 * w, freq1: 420 * w, q: 2.2, attack: 0.05, decay: 0.7, gain: 0.3 * g });
  c.burst(out, out0, { type: "highpass", freq: 4200, freq1: 3000, q: 0.8, attack: 0.04, decay: 0.35, gain: 0.05 * g });
  c.tone(out, out0, { type: "sawtooth", f0: 64 * w, f1: 52 * w, glide: 0.65, attack: 0.06, decay: 0.62, gain: 0.05 * g, detune: 9 });
  // The wet in it: a few soft clicks as it lets go.
  for (let k = 0; k < 4; k++) c.click(out, out0 + 0.08 + k * between(0.08, 0.13), between(1200, 2200), 0.05 * g, 0.005, 3);
}

export const hollow: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "breath") {
    breath(c, out, t, g * BREATH);
    return;
  }
  if (cue.variant === "wake") {
    gasp(c, out, t, g);
    shriek(c, out, t + 0.28, g * 0.9, 0.8);
    return;
  }
  shriek(c, out, t, g, 1);
};

/** A struck note, a soft octave over it. */
function note(c: AudioCore, out: AudioNode, t: number, f: number, decay: number, gain: number, attack = 0.004): void {
  c.tone(out, t, { type: "triangle", f0: f, attack, decay, gain });
  c.tone(out, t, { f0: f * 2, attack, decay: decay * 0.45, gain: gain * 0.2 });
}

export const dread: Recipe = (c, out, t, cue) => {
  const g = cue.gain * STING;
  switch (cue.variant) {
    case "wake":
      // The blow, the reeds a semitone apart swelling out of it (D, E flat, the A flat over: a tritone in it), the cry far off.
      c.tone(out, t, { f0: 52, f1: 30, glide: 0.7, attack: 0.004, decay: 1.2, gain: 0.34 * g });
      c.burst(out, t, { type: "lowpass", freq: 300, freq1: 90, q: 0.8, attack: 0.006, decay: 0.5, gain: 0.2 * g, brown: true });
      for (const [f, level] of [[73.4, 0.06], [77.8, 0.05], [103.8, 0.035]] as const) {
        c.tone(out, t + 0.05, { type: "sawtooth", f0: f, f1: f * 0.98, glide: 1.6, attack: 0.5, decay: 1.4, gain: level * g });
      }
      c.tone(out, t + 0.35, { f0: 1480, f1: 980, glide: 1.1, attack: 0.15, decay: 1.1, gain: 0.012 * g });
      c.tone(out, t + 0.35, { f0: 1510, f1: 1000, glide: 1.1, attack: 0.15, decay: 1.0, gain: 0.008 * g });
      return;
    case "turn":
      c.burst(out, t, { type: "lowpass", freq: 260, q: 0.7, attack: 0.004, decay: 0.12, gain: 0.14 * g });
      c.tone(out, t, { f0: 70, f1: 44, glide: 0.3, attack: 0.004, decay: 0.45, gain: 0.22 * g });
      note(c, out, t + 0.02, 207.7, 0.9, 0.06 * g);
      note(c, out, t + 0.02, 293.7, 0.8, 0.045 * g);
      c.tone(out, t + 0.04, { type: "sawtooth", f0: 146.8, f1: 138.6, glide: 0.8, attack: 0.08, decay: 0.8, gain: 0.025 * g });
      return;
    case "turned":
      // The heart: lub-dub, twice, slowing; the cluster sliding down; a thin whine left ringing.
      for (const at of [0, 0.62]) {
        c.tone(out, t + at, { f0: 62, f1: 44, glide: 0.12, attack: 0.004, decay: 0.2, gain: 0.32 * g });
        c.tone(out, t + at + 0.17, { f0: 56, f1: 40, glide: 0.1, attack: 0.004, decay: 0.16, gain: 0.22 * g });
      }
      for (const [f, level] of [[155.6, 0.05], [164.8, 0.045], [233.1, 0.03]] as const) {
        c.tone(out, t + 0.05, { type: "sawtooth", f0: f, f1: f * 0.7, glide: 1.6, attack: 0.1, decay: 1.6, gain: level * g });
      }
      c.tone(out, t + 0.3, { f0: 3520, f1: 3400, glide: 1.6, attack: 0.3, decay: 1.6, gain: 0.006 * g });
      return;
    case "dawn":
      c.burst(out, t, { type: "lowpass", freq: 500, q: 0.7, attack: 0.5, decay: 1.2, gain: 0.1 * g, brown: true });
      note(c, out, t, 293.7, 0.6, 0.06 * g, 0.02);
      note(c, out, t + 0.16, 370, 0.6, 0.06 * g, 0.02);
      note(c, out, t + 0.32, 440, 0.7, 0.065 * g, 0.02);
      note(c, out, t + 0.5, 587.3, 1.6, 0.075 * g, 0.02);
      c.tone(out, t + 0.5, { type: "triangle", f0: 146.8, attack: 0.3, decay: 1.6, gain: 0.05 * g });
      for (const f of [1760, 2217, 2637]) c.tone(out, t + 0.55, { f0: f * wobble(0.004), attack: 0.4, decay: 1.4, gain: 0.006 * g });
      return;
    case "fallen":
      for (const [f, level] of [[110, 0.05], [116.5, 0.045], [155.6, 0.035]] as const) {
        c.tone(out, t, { type: "sawtooth", f0: f, f1: f * 0.5, glide: 1.4, attack: 0.02, decay: 1.5, gain: level * g });
      }
      c.tone(out, t, { f0: 60, f1: 32, glide: 1, attack: 0.01, decay: 1.4, gain: 0.3 * g });
      c.ring(out, t + 0.1, 98, [1, 2.37, 3.81, 5.43], 2.2, 0.08 * g);
      return;
    default:
      // Another night: one low toll.
      c.ring(out, t, 82.4, [1, 2.76, 5.4, 8.93], 2.4, 0.1 * g);
      c.tone(out, t, { f0: 41.2, attack: 0.02, decay: 1.8, gain: 0.16 * g });
  }
};

/**
 * The night's far-off sounds (its bed's: audio/mode-sound-nightfall.ts), each played by the bed darkened by distance
 * and from one side: a cry a long way off, falling; a dog howling at it; slow knocks on sheet metal somewhere.
 */
export const NIGHT_FAR_SOUNDS: readonly Far[] = [
  (c, out, t) => {
    const f = between(620, 760);
    c.tone(out, t, { type: "sawtooth", f0: f, f1: f * 0.55, glide: 1.1, attack: 0.08, decay: 1.2, gain: 0.12, detune: 20 });
    c.burst(out, t, { freq: f * 1.6, freq1: f, q: 6, attack: 0.08, decay: 1.1, gain: 0.3 });
  },
  (c, out, t) => {
    const f = between(430, 500);
    c.tone(out, t, { type: "triangle", f0: f * 0.92, f1: f, glide: 0.5, attack: 0.4, decay: 1.6, gain: 0.3 });
    c.tone(out, t + 0.6, { type: "triangle", f0: f, f1: f * 0.8, glide: 1.2, attack: 0.1, decay: 1.4, gain: 0.22 });
  },
  (c, out, t) => {
    const f = between(120, 170);
    for (let k = 0; k < 3; k++) c.ring(out, t + k * between(0.5, 0.8), f * between(0.98, 1.02), [1, 2.4, 4.1], 0.5, 0.45 - k * 0.08);
  },
];

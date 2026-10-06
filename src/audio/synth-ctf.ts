/**
 * Capture the Flag's stings (the cues are audio/cues-ctf.ts'): the few notes that say how the flags are going, heard in
 * the head — never placed in the world, so they say nothing of where anyone is beyond what the HUD's markers show. Each
 * has two variants by whose news it is for the local player: `-good` (its side's gain) and `-bad` (its loss).
 *
 * - **take** — a flag off its stand or the floor: "good", a snap and two notes leaping up a fifth, quick (it is on
 *   someone's back now); "bad", a hard knock and two reeds a semitone apart falling over a low pulse — the alarm of a
 *   flag gone;
 * - **drop** — its carrier down: "good" (theirs fell with ours), a soft thud and a note lifting a fourth; "bad" (ours
 *   fell with theirs), the thud and a note sagging down;
 * - **return** — a flag back on its stand: "good" (ours), two bell notes resolving up to the tonic; "bad" (theirs), two
 *   notes stepping down, unresolved;
 * - **capture** — a flag brought home: "good", a low hit and a major arpeggio climbing to the octave, the top held
 *   with a shimmer over it; "bad", a low drum and three notes falling through a minor chord, dull and slow.
 *
 * One-shots only: every voice stops by itself (no loop: the desktop app's looped-buffer trap, audio/guard.ts, never
 * meets them).
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";

/** The stings' own level: Heist's, a little louder — a capture is the match's news. */
const LEVEL = 0.85;

/** A struck note with a soft octave over it. */
function note(c: AudioCore, out: AudioNode, t: number, f: number, decay: number, gain: number): void {
  c.tone(out, t, { type: "triangle", f0: f, attack: 0.004, decay, gain });
  c.tone(out, t, { f0: f * 2, attack: 0.004, decay: decay * 0.45, gain: gain * 0.2 });
}

/** A bell: a sine with its inharmonic partials ringing down. */
function bell(c: AudioCore, out: AudioNode, t: number, f: number, decay: number, gain: number): void {
  c.ring(out, t, f, [1, 2.01, 2.76, 4.07], decay, gain);
}

/** A low hit under a sting: a skin struck and sagging. */
function hit(c: AudioCore, out: AudioNode, t: number, f0: number, f1: number, gain: number): void {
  c.tone(out, t, { f0, f1, glide: 0.2, attack: 0.003, decay: 0.32, gain });
  c.burst(out, t, { type: "lowpass", freq: 260, q: 0.7, attack: 0.004, decay: 0.08, gain: gain * 0.45 });
}

function take(c: AudioCore, out: AudioNode, t: number, g: number, good: boolean): void {
  if (good) {
    c.click(out, t, 2600, 0.14 * g, 0.012, 3);
    note(c, out, t + 0.01, 587.3, 0.22, 0.085 * g);
    note(c, out, t + 0.1, 880, 0.5, 0.095 * g);
    c.tone(out, t + 0.1, { f0: 1760, attack: 0.02, decay: 0.3, gain: 0.012 * g });
    return;
  }
  c.burst(out, t, { type: "highpass", freq: 2200, q: 0.7, attack: 0.001, decay: 0.035, gain: 0.14 * g });
  c.click(out, t, 1400, 0.18 * g, 0.014, 2);
  for (const [f, level] of [[329.6, 0.045], [311.1, 0.045]] as const) c.tone(out, t + 0.004, { type: "sawtooth", f0: f, f1: f * 0.94, glide: 0.5, attack: 0.008, decay: 0.55, gain: level * g });
  c.tone(out, t, { f0: 70, f1: 44, glide: 0.3, attack: 0.004, decay: 0.42, gain: 0.26 * g });
  c.tone(out, t + 0.28, { f0: 66, f1: 44, glide: 0.25, attack: 0.004, decay: 0.3, gain: 0.14 * g });
}

function drop(c: AudioCore, out: AudioNode, t: number, g: number, good: boolean): void {
  c.burst(out, t, { type: "lowpass", freq: 340, q: 0.8, attack: 0.004, decay: 0.12, gain: 0.12 * g });
  c.tone(out, t, { f0: 110, f1: 70, glide: 0.18, attack: 0.003, decay: 0.24, gain: 0.16 * g });
  if (!good) {
    c.tone(out, t + 0.06, { type: "triangle", f0: 392, f1: 311.1, glide: 0.45, attack: 0.01, decay: 0.6, gain: 0.07 * g });
    return;
  }
  note(c, out, t + 0.06, 392, 0.2, 0.06 * g);
  note(c, out, t + 0.16, 523.3, 0.55, 0.07 * g);
}

function giveBack(c: AudioCore, out: AudioNode, t: number, g: number, good: boolean): void {
  if (good) {
    bell(c, out, t, 784, 0.6, 0.05 * g);
    bell(c, out, t + 0.16, 1046.5, 1.1, 0.06 * g);
    note(c, out, t + 0.16, 523.3, 0.8, 0.04 * g);
    return;
  }
  note(c, out, t, 440, 0.4, 0.065 * g);
  note(c, out, t + 0.2, 349.2, 0.7, 0.065 * g);
}

function capture(c: AudioCore, out: AudioNode, t: number, g: number, good: boolean): void {
  if (good) {
    hit(c, out, t, 98, 58, 0.26 * g);
    note(c, out, t, 261.6, 0.3, 0.085 * g);
    note(c, out, t + 0.1, 329.6, 0.3, 0.085 * g);
    note(c, out, t + 0.2, 392, 0.32, 0.09 * g);
    note(c, out, t + 0.3, 523.3, 1.3, 0.11 * g);
    bell(c, out, t + 0.3, 1046.5, 1.2, 0.035 * g);
    c.burst(out, t + 0.3, { type: "highpass", freq: 6000, freq1: 9000, q: 0.5, attack: 0.08, decay: 0.9, gain: 0.02 * g });
    return;
  }
  hit(c, out, t, 82, 46, 0.28 * g);
  note(c, out, t + 0.02, 392, 0.45, 0.075 * g);
  note(c, out, t + 0.26, 311.1, 0.5, 0.075 * g);
  note(c, out, t + 0.5, 261.6, 1.2, 0.08 * g);
  c.tone(out, t + 0.5, { f0: 65.4, attack: 0.02, decay: 1, gain: 0.12 * g });
}

export const flag: Recipe = (c, out, t, cue) => {
  const g = cue.gain * LEVEL;
  const [what, tone] = cue.variant.split("-");
  const good = tone !== "bad";
  switch (what) {
    case "take":
      return take(c, out, t, g, good);
    case "drop":
      return drop(c, out, t, g, good);
    case "return":
      return giveBack(c, out, t, g, good);
    default:
      return capture(c, out, t, g, good);
  }
};

/**
 * Heist's stings (docs/plan M14): the few notes that say how the night is going, heard in the head — never placed in
 * the world, so they say nothing of where anyone is. Low and short: they sit under the scene's own sound.
 *
 * - **suspicion** — a guard has noticed something: one low, muffled drum and a thin note over it that bends up, the
 *   way a question does. It never startles.
 * - **sting**, by variant —
 *   "alarm": seen. A hard knock, a close cluster of three low reeds a semitone apart falling a little, the drop under
 *   them: sharp, and over in half a second (the siren carries on from there: audio/siren.ts);
 *   "caution": the alarm has run out. Two soft notes stepping down, unresolved: they have not forgotten;
 *   "win": out with the loot. A low thump and three notes rising to the octave, the last one held;
 *   "lose": caught. Three notes falling to the low fifth, dull, over a soft thud.
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";

/** The stings' own level: under a door's latch. */
const LEVEL = 0.8;

export const suspicion: Recipe = (c, out, t, cue) => {
  const g = cue.gain * LEVEL;
  // The drum: a low skin struck with a soft mallet, its pitch sagging.
  c.tone(out, t, { f0: 86, f1: 70, glide: 0.4, attack: 0.012, decay: 0.6, gain: 0.16 * g });
  c.burst(out, t, { type: "lowpass", freq: 240, q: 0.7, attack: 0.006, decay: 0.09, gain: 0.1 * g });
  // The question: a thin note bending up a whole tone, a fifth under it.
  c.tone(out, t + 0.07, { f0: 392, f1: 440, glide: 0.3, attack: 0.05, decay: 0.5, gain: 0.03 * g });
  c.tone(out, t + 0.07, { type: "triangle", f0: 261.6, f1: 293.7, glide: 0.3, attack: 0.05, decay: 0.42, gain: 0.02 * g });
};

/** A struck note with a soft octave over it. */
function note(c: AudioCore, out: AudioNode, t: number, f: number, decay: number, gain: number): void {
  c.tone(out, t, { type: "triangle", f0: f, attack: 0.004, decay, gain });
  c.tone(out, t, { f0: f * 2, attack: 0.004, decay: decay * 0.45, gain: gain * 0.2 });
}

export const sting: Recipe = (c, out, t, cue) => {
  const g = cue.gain * LEVEL;
  switch (cue.variant) {
    case "alarm":
      // The knock, the reeds a semitone apart (A, B flat, the octave's E flat: nothing settles), the drop.
      c.burst(out, t, { type: "highpass", freq: 2400, q: 0.7, attack: 0.001, decay: 0.04, gain: 0.16 * g });
      c.click(out, t, 1500, 0.2 * g, 0.014, 2);
      for (const [f, level] of [[220, 0.05], [233.1, 0.045], [311.1, 0.03]] as const) {
        c.tone(out, t + 0.004, { type: "sawtooth", f0: f, f1: f * 0.965, glide: 0.4, attack: 0.006, decay: 0.42, gain: level * g });
      }
      c.tone(out, t, { f0: 74, f1: 40, glide: 0.25, attack: 0.003, decay: 0.34, gain: 0.3 * g });
      return;
    case "caution":
      note(c, out, t, 196, 0.5, 0.07 * g);
      note(c, out, t + 0.22, 174.6, 0.75, 0.07 * g);
      return;
    case "win":
      c.tone(out, t, { f0: 98, f1: 62, glide: 0.18, attack: 0.003, decay: 0.3, gain: 0.2 * g });
      note(c, out, t, 293.7, 0.3, 0.09 * g);
      note(c, out, t + 0.11, 440, 0.3, 0.09 * g);
      note(c, out, t + 0.22, 587.3, 0.95, 0.1 * g);
      c.tone(out, t + 0.24, { f0: 1760, attack: 0.02, decay: 0.5, gain: 0.012 * g });
      return;
    default:
      // Caught.
      c.tone(out, t, { f0: 80, f1: 48, glide: 0.22, attack: 0.004, decay: 0.34, gain: 0.24 * g });
      c.burst(out, t, { type: "lowpass", freq: 220, q: 0.7, attack: 0.005, decay: 0.1, gain: 0.12 * g });
      note(c, out, t + 0.02, 220, 0.4, 0.075 * g);
      note(c, out, t + 0.2, 174.6, 0.45, 0.075 * g);
      note(c, out, t + 0.4, 146.8, 1.1, 0.08 * g);
  }
};

/**
 * What is called down out of the sky, heard (the sim's `call` action, sim/items/call.ts; audio/cues-calls.ts):
 *
 * - `call` by variant — what calling with an item sounds like (its look: `nature.call.sound`) and its moment: `-read`
 *   as its channel starts, `-cast` as the call is made, `-deny` on a point it cannot be called on.
 *   **scroll**: read — the parchment pulled open, dry and crackling, then a breath of words under a chord that
 *   gathers for as long as the reading takes (`amount`, s); cast — the chord let go at once: a struck bell, the
 *   air rushing up after what was called, a low thud as the scroll burns out; deny — the parchment snapping shut,
 *   two dull notes falling.
 * - `meteor` — what comes down (the sim's `incoming`, `amount` its eta, s; its look's `incoming`): heard where it
 *   will strike. A low roar that builds all the way down, a whistle sliding down through it with a darker twin
 *   under it, fire spitting faster and faster, a sub note swelling beneath — all cut off as it lands (the blast is
 *   the `explode` cue's).
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The longest a reading is voiced (s): the cue's time, less its tail. */
const READ_MAX = 1.3;
/** The longest a fall is voiced (s). */
const FALL_MAX = 3.2;

/** Parchment handled: a dry run of tiny crackles over a soft rustle, `dur` s long. */
function parchment(c: Parameters<Recipe>[0], out: AudioNode, t: number, dur: number, gain: number): void {
  const n = Math.round(dur / 0.016);
  for (let i = 0; i < n; i++) {
    const at = t + (i * dur) / n + between(0, 0.006);
    c.burst(out, at, { freq: between(1500, 3400), q: 2.4, attack: 0.001, decay: between(0.005, 0.014), gain: between(0.03, 0.09) * gain });
  }
  c.burst(out, t, { freq: 900, freq1: 2200, q: 0.9, attack: dur * 0.5, decay: dur * 0.5, gain: 0.05 * gain });
}

export const call: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.02);
  switch (cue.variant) {
    case "scroll-read": {
      const dur = Math.min(READ_MAX, Math.max(0.3, cue.amount));
      parchment(c, out, t, 0.22, g);
      // The words: a breath that rises; the chord gathering under it (a fifth and its octave, each a hair sharp of the last).
      c.burst(out, t + 0.12, { freq: 700 * w, freq1: 2100 * w, q: 2.6, attack: dur * 0.8, decay: dur * 0.2, gain: 0.07 * g });
      c.tone(out, t + 0.1, { type: "triangle", f0: 196 * w, f1: 207 * w, glide: dur, attack: dur * 0.85, decay: 0.12, gain: 0.07 * g });
      c.tone(out, t + 0.14, { type: "sine", f0: 293.7 * w, f1: 311 * w, glide: dur, attack: dur * 0.85, decay: 0.12, gain: 0.06 * g, detune: 6 });
      c.tone(out, t + 0.18, { type: "sine", f0: 587.3 * w, f1: 622 * w, glide: dur, attack: dur * 0.9, decay: 0.1, gain: 0.035 * g, detune: -5 });
      return;
    }
    case "scroll-cast":
      // The bell; the air going up after it; the scroll burnt out.
      c.ring(out, t, 622 * w, [1, 2.0, 2.99, 4.17, 5.4], 1.25, 0.11 * g);
      c.tone(out, t, { type: "triangle", f0: 311 * w, f1: 1244 * w, glide: 0.28, attack: 0.02, decay: 0.3, gain: 0.07 * g });
      c.burst(out, t, { freq: 420 * w, freq1: 4600 * w, q: 1.3, attack: 0.22, decay: 0.14, gain: 0.22 * g });
      c.tone(out, t + 0.02, { f0: 130, f1: 46, glide: 0.2, attack: 0.004, decay: 0.3, gain: 0.3 * g });
      for (let i = 0; i < 6; i++) c.click(out, t + between(0.02, 0.3), between(2600, 5200), between(0.04, 0.1) * g, between(0.004, 0.012), 3);
      return;
    case "scroll-deny":
      parchment(c, out, t, 0.07, 1.4 * g);
      c.tone(out, t + 0.03, { type: "triangle", f0: 330 * w, f1: 300 * w, glide: 0.08, attack: 0.004, decay: 0.09, gain: 0.1 * g });
      c.tone(out, t + 0.13, { type: "triangle", f0: 233 * w, f1: 200 * w, glide: 0.12, attack: 0.004, decay: 0.14, gain: 0.1 * g });
      return;
  }
};

export const meteor: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const eta = Math.min(FALL_MAX, Math.max(0.4, cue.amount));
  const w = wobble(0.04);
  // The roar building: the air torn open ahead of it, low first, then the whole band.
  c.burst(out, t, { type: "lowpass", freq: 140, freq1: 1500 * w, q: 0.7, attack: eta * 0.97, decay: 0.05, gain: 0.5 * g, brown: true });
  c.burst(out, t, { freq: 420 * w, freq1: 2600 * w, q: 0.9, attack: eta * 0.97, decay: 0.05, gain: 0.22 * g });
  // The whistle sliding down through it, and its darker twin a tritone under.
  c.tone(out, t, { type: "sine", f0: 1180 * w, f1: 250 * w, glide: eta, attack: eta * 0.95, decay: 0.07, gain: 0.26 * g });
  c.tone(out, t, { type: "triangle", f0: 834 * w, f1: 177 * w, glide: eta, attack: eta * 0.95, decay: 0.07, gain: 0.12 * g, detune: -9 });
  // The weight under it.
  c.tone(out, t, { f0: 38, f1: 62, glide: eta, attack: eta * 0.96, decay: 0.06, gain: 0.42 * g });
  // Fire spitting off it, faster as it comes (their times crowd toward the end).
  const spits = Math.round(9 * eta);
  for (let i = 0; i < spits; i++) {
    const at = eta * (1 - Math.pow(Math.random(), 1.8));
    c.burst(out, t + at, { type: "highpass", freq: between(1900, 4200), q: 0.7, attack: 0.001, decay: between(0.012, 0.035), gain: (0.03 + 0.09 * (at / eta)) * g });
  }
};

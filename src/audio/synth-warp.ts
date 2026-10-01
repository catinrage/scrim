/**
 * Jumps heard (the `warp` cue, audio/cues-jumps.ts), by variant — a jump's sound (its item's look: `SoundLook.warp`)
 * and where it is heard: `-out` where the soldier left, `-in` where it comes out, `-fail` for one that could not be.
 *
 * - **rift** (a dagger thrown and jumped to): out — the air drawn into the seam, a breath rising and cut short, a
 *   soft thump as it shuts; in — the seam torn open: a hard crack, a bright shard of partials ringing down, a low
 *   thud under it and the air let go; fail — a spit of sparks and a buzzing note dropping away.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

export const warp: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.03);
  switch (cue.variant) {
    case "rift-out":
      c.burst(out, t, { freq: 420 * w, freq1: 3800 * w, q: 1.5, attack: 0.1, decay: 0.04, gain: 0.3 * g });
      c.tone(out, t, { type: "triangle", f0: 220 * w, f1: 880 * w, glide: 0.11, attack: 0.08, decay: 0.05, gain: 0.1 * g });
      c.tone(out, t + 0.11, { f0: 170, f1: 55, glide: 0.1, attack: 0.002, decay: 0.14, gain: 0.3 * g });
      c.click(out, t + 0.11, 2400 * w, 0.14 * g, 0.012, 3);
      return;
    case "rift-in":
      c.click(out, t, 5200 * w, 0.5 * g, 0.006, 2);
      c.burst(out, t, { type: "highpass", freq: 2600, q: 0.7, attack: 0.0006, decay: 0.045, gain: 0.5 * g });
      c.tone(out, t, { f0: 118 * w, f1: 44, glide: 0.2, attack: 0.002, decay: 0.32, gain: 0.5 * g });
      c.ring(out, t + 0.006, 1760 * w, [1, 1.5, 2.02, 3.01], 0.7, 0.085 * g);
      c.tone(out, t + 0.01, { type: "triangle", f0: 2640 * w, f1: 1320 * w, glide: 0.25, attack: 0.003, decay: 0.3, gain: 0.05 * g, detune: 11 });
      c.burst(out, t + 0.02, { freq: 2800 * w, freq1: 520, q: 1.0, attack: 0.02, decay: 0.32, gain: 0.22 * g });
      return;
    case "rift-fail":
      for (let i = 0; i < 5; i++) c.click(out, t + between(0, 0.16), between(2200, 5200), between(0.06, 0.14) * g, between(0.004, 0.012), 3);
      c.tone(out, t, { type: "sawtooth", f0: 520 * w, f1: 110, glide: 0.24, attack: 0.004, decay: 0.26, gain: 0.07 * g });
      c.burst(out, t, { freq: 1500 * w, freq1: 380, q: 2.0, attack: 0.008, decay: 0.2, gain: 0.12 * g });
      return;
  }
};

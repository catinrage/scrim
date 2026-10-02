/**
 * Jumps heard (the `warp` cue, audio/cues-jumps.ts), by variant — a jump's sound (its item's look: `SoundLook.warp`)
 * and where it is heard: `-out` where the soldier left, `-in` where it comes out, `-fail` for one that could not be.
 *
 * - **rift** (a dagger thrown and jumped to): out — the air drawn into the seam, a breath rising and cut short, a
 *   soft thump as it shuts; in — the seam torn open: a hard crack, a bright shard of partials ringing down, a low
 *   thud under it and the air let go; fail — a spit of sparks and a buzzing note dropping away.
 * - **swap** (a changeling bolt): fire — the bolt leaving the hand: a soft pluck, two notes a fifth apart, one sliding
 *   up as the other slides down; in — where each of the two comes out: the same two notes crossing in a blink, a pop
 *   of air and a glassy ring; fail — the bolt spent on a wall or run out: the two notes sagging apart, a dull tap.
 * - **rewind** (an hourglass turned): out — where it left: clockwork run backwards, ticks crowding together as a
 *   breath of air is drawn off down the scale; in — where it stands again: a note wound up from nothing into a
 *   clock's chime, a soft thud under it, then the escapement catching — three ticks, each later and quieter; fail —
 *   a dry tick and its tock: the works will not turn.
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
    case "swap-fire":
      c.click(out, t, 3600 * w, 0.22 * g, 0.008, 3);
      c.tone(out, t, { type: "sine", f0: 520 * w, f1: 780 * w, glide: 0.16, attack: 0.004, decay: 0.2, gain: 0.26 * g });
      c.tone(out, t, { type: "sine", f0: 780 * w, f1: 520 * w, glide: 0.16, attack: 0.004, decay: 0.2, gain: 0.22 * g });
      c.tone(out, t + 0.01, { type: "triangle", f0: 1560 * w, f1: 1040 * w, glide: 0.12, attack: 0.003, decay: 0.12, gain: 0.06 * g, detune: 9 });
      c.burst(out, t + 0.01, { freq: 2400 * w, freq1: 900, q: 1.2, attack: 0.012, decay: 0.16, gain: 0.1 * g });
      return;
    case "swap-in":
      c.tone(out, t, { type: "sine", f0: 440 * w, f1: 880 * w, glide: 0.07, attack: 0.002, decay: 0.16, gain: 0.3 * g });
      c.tone(out, t, { type: "sine", f0: 880 * w, f1: 440 * w, glide: 0.07, attack: 0.002, decay: 0.16, gain: 0.26 * g });
      c.burst(out, t, { type: "lowpass", freq: 900, freq1: 220, q: 0.7, attack: 0.002, decay: 0.1, gain: 0.4 * g });
      c.tone(out, t, { f0: 130 * w, f1: 58, glide: 0.12, attack: 0.002, decay: 0.2, gain: 0.34 * g });
      c.ring(out, t + 0.03, 1320 * w, [1, 1.5, 2.25], 0.5, 0.05 * g);
      c.burst(out, t + 0.02, { freq: 2600 * w, freq1: 700, q: 1.0, attack: 0.02, decay: 0.22, gain: 0.14 * g });
      return;
    case "swap-fail":
      c.tone(out, t, { type: "sine", f0: 640 * w, f1: 300, glide: 0.2, attack: 0.003, decay: 0.22, gain: 0.14 * g });
      c.tone(out, t, { type: "sine", f0: 500 * w, f1: 380, glide: 0.2, attack: 0.003, decay: 0.2, gain: 0.1 * g });
      c.burst(out, t, { type: "lowpass", freq: 700, freq1: 200, q: 0.7, attack: 0.002, decay: 0.07, gain: 0.3 * g });
      for (let i = 0; i < 3; i++) c.click(out, t + between(0, 0.1), between(2400, 4800), between(0.05, 0.11) * g, between(0.004, 0.01), 3);
      return;
    case "rewind-out":
      // Ticks crowding together (each gap shorter, each a little higher), the air drawn off under them.
      for (let i = 0, at = 0, gap = 0.05; i < 6; i++, at += gap, gap *= 0.72) c.click(out, t + at, (2600 + i * 380) * w, (0.2 - i * 0.02) * g, 0.008, 3);
      c.burst(out, t, { freq: 3400 * w, freq1: 480, q: 1.4, attack: 0.01, decay: 0.2, gain: 0.26 * g });
      c.tone(out, t, { type: "triangle", f0: 880 * w, f1: 220 * w, glide: 0.2, attack: 0.01, decay: 0.2, gain: 0.08 * g });
      return;
    case "rewind-in":
      // Wound up from nothing into the chime; the thud of the body; the escapement catching.
      c.tone(out, t, { type: "triangle", f0: 196 * w, f1: 784 * w, glide: 0.16, attack: 0.12, decay: 0.1, gain: 0.14 * g });
      c.burst(out, t, { freq: 500, freq1: 3000 * w, q: 1.2, attack: 0.14, decay: 0.05, gain: 0.2 * g });
      c.ring(out, t + 0.16, 1046.5 * w, [1, 2, 3.01, 4.2], 0.8, 0.09 * g);
      c.tone(out, t + 0.16, { f0: 140 * w, f1: 52, glide: 0.16, attack: 0.002, decay: 0.26, gain: 0.36 * g });
      for (let i = 0, at = 0.3, gap = 0.11; i < 3; i++, at += gap, gap *= 1.35) c.click(out, t + at, (i % 2 === 0 ? 2100 : 1600) * w, (0.14 - i * 0.035) * g, 0.01, 3);
      return;
    case "rewind-fail":
      c.click(out, t, 2100 * w, 0.2 * g, 0.01, 3);
      c.click(out, t + 0.11, 1500 * w, 0.16 * g, 0.012, 3);
      c.burst(out, t + 0.11, { type: "lowpass", freq: 500, freq1: 180, q: 0.7, attack: 0.002, decay: 0.06, gain: 0.16 * g });
      return;
  }
};

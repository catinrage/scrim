/**
 * Light and shadow heard (synthesized, as every sound in the game; their cues: audio/cues-light.ts).
 *
 * `dark` — a darkness, by variant:
 *
 * - "open" — a lantern of black glass breaking and the dark coming out of it (its look's `shatter: "dark"`): the
 *   glass, small and dry; then the air going in after the light — a breath drawn in that swells and is cut short —
 *   over a note that sinks out of hearing, two low tones beating under it as the dome settles;
 * - "sear" — a searing light burning a hole through it: a bright hiss that bites and trails off, spits in it, the
 *   thin ring of the light getting through;
 * - "burnt" — the last of it going up: a rush that rises as it goes, a crackle of embers after it, and the air let
 *   back in — a soft low thump.
 */
import { between, wobble, type Recipe } from "./synth-kit";

export const dark: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.04);
  switch (cue.variant) {
    case "sear": {
      c.burst(out, t, { type: "highpass", freq: 5600 * w, freq1: 3000, q: 0.7, attack: 0.006, decay: 0.38, gain: 0.32 * g });
      c.burst(out, t + 0.01, { freq: 2300 * w, freq1: 1200, q: 1.2, attack: 0.02, decay: 0.28, gain: 0.16 * g });
      for (let i = 0; i < 4; i++) c.click(out, t + between(0.01, 0.3), between(2600, 6200), between(0.08, 0.17) * g, between(0.008, 0.02), 3);
      c.tone(out, t, { f0: 2960 * w, f1: 3320 * w, glide: 0.2, attack: 0.01, decay: 0.3, gain: 0.03 * g, detune: 9 });
      return;
    }
    case "burnt": {
      // The rush as it goes up, rising; the embers after it; the air let back in.
      c.burst(out, t, { freq: 320 * w, freq1: 2600 * w, q: 1.1, attack: 0.28, decay: 0.5, gain: 0.34 * g });
      c.burst(out, t + 0.05, { type: "highpass", freq: 3400, freq1: 6400, q: 0.6, attack: 0.3, decay: 0.55, gain: 0.14 * g });
      for (let i = 0; i < 12; i++) c.click(out, t + 0.2 + Math.pow(Math.random(), 0.8) * 0.9, between(2200, 6000), between(0.04, 0.1) * g, between(0.008, 0.024), 3);
      c.tone(out, t + 0.3, { f0: 46, f1: 88 * w, glide: 0.12, attack: 0.02, decay: 0.34, gain: 0.3 * g });
      return;
    }
    default: {
      // "open". Its glass: a dry crunch, a few pieces ringing — small, a lantern's, not a bottle's.
      c.burst(out, t, { freq: 3100 * w, q: 0.9, attack: 0.001, decay: 0.05, gain: 0.42 * g });
      c.burst(out, t, { type: "highpass", freq: 5200, q: 0.7, attack: 0.001, decay: 0.09, gain: 0.26 * g });
      for (let i = 0; i < 5; i++) c.ring(out, t + between(0.01, 0.16), between(2400, 5200), [1, 1.48, 2.3], between(0.05, 0.12), between(0.02, 0.045) * g);
      // The air going in after the light: a breath drawn in, swelling, cut short.
      c.burst(out, t + 0.04, { freq: 420 * w, freq1: 1700 * w, q: 1.5, attack: 0.5, decay: 0.07, gain: 0.3 * g });
      c.burst(out, t + 0.04, { type: "lowpass", freq: 260, freq1: 620, q: 0.7, attack: 0.5, decay: 0.09, gain: 0.3 * g, brown: true });
      // The note that sinks out of hearing, and the dome settling: two low tones beating.
      c.tone(out, t + 0.03, { f0: 132 * w, f1: 34, glide: 0.7, attack: 0.04, decay: 1.1, gain: 0.46 * g });
      c.tone(out, t + 0.55, { f0: 55, f1: 49, glide: 1.2, attack: 0.12, decay: 1.25, gain: 0.2 * g });
      c.tone(out, t + 0.55, { f0: 58.2, f1: 51, glide: 1.2, attack: 0.12, decay: 1.25, gain: 0.17 * g });
      c.burst(out, t + 0.58, { type: "lowpass", freq: 180, q: 0.6, attack: 0.02, decay: 0.5, gain: 0.22 * g, brown: true });
    }
  }
};

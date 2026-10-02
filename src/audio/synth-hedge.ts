/**
 * What an area raises, heard (the sim's `AreaDef.raises`: a hedge of thorn; audio/cues-hedge.ts), by variant — a
 * hedge's sound (its area look's `hedge.sound`) and its moment: `-grow` where it starts (for as long as it grows:
 * `amount`, s), `-wither` as it goes at its time's end, `-burn` as fire takes the last of it.
 *
 * - **thorn**: grow — the pod splitting with a woody crack, then the thicket forcing its way up: green wood
 *   creaking and stretching, leaves rustling out faster and faster, a low groan of roots under it, settling with a
 *   last rustle; wither — a long dry rustle running down, twigs ticking as they fall; burn — a fierce crackle, a
 *   rush of flame taking the dry leaves, a soft thud of what is left dropping.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The longest a growing is voiced (s): the cue's time, less its tail. */
const GROW_MAX = 1.5;

export const hedge: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.05);
  switch (cue.variant) {
    case "thorn-grow": {
      const dur = Math.min(GROW_MAX, Math.max(0.4, cue.amount));
      // The pod splits.
      c.click(out, t, 1900 * w, 0.3 * g, 0.007, 3);
      c.burst(out, t, { freq: 900 * w, freq1: 320, q: 1.6, attack: 0.002, decay: 0.09, gain: 0.2 * g });
      // Green wood creaking as it stretches: short glides, each a little higher.
      const creaks = Math.round(dur / 0.16);
      for (let i = 0; i < creaks; i++) {
        const u = i / Math.max(1, creaks - 1);
        const f = (150 + 170 * u) * between(0.9, 1.15);
        c.tone(out, t + 0.05 + dur * u * 0.9 + between(0, 0.03), { type: "sawtooth", f0: f, f1: f * between(1.15, 1.5), glide: 0.09, attack: 0.01, decay: between(0.05, 0.1), gain: between(0.025, 0.05) * g });
      }
      // Leaves rustling out, faster toward the end; the roots' groan under it.
      const leaves = Math.round(dur * 26);
      for (let i = 0; i < leaves; i++) {
        const at = dur * Math.sqrt(i / leaves);
        c.burst(out, t + 0.04 + at + between(0, 0.02), { type: "highpass", freq: between(2600, 5200), q: 0.8, attack: 0.002, decay: between(0.015, 0.045), gain: between(0.02, 0.06) * g });
      }
      c.tone(out, t + 0.03, { f0: 58 * w, f1: 82 * w, glide: dur, attack: dur * 0.6, decay: dur * 0.35, gain: 0.16 * g });
      c.burst(out, t + dur, { type: "highpass", freq: 3200, q: 0.7, attack: 0.01, decay: 0.16, gain: 0.07 * g });
      return;
    }
    case "thorn-wither": {
      c.burst(out, t, { type: "highpass", freq: 3800 * w, freq1: 1500, q: 0.8, attack: 0.05, decay: 0.75, gain: 0.11 * g });
      for (let i = 0; i < 12; i++) c.click(out, t + between(0.05, 0.85), between(1400, 3000), between(0.03, 0.08) * g, between(0.004, 0.01), 4);
      c.tone(out, t, { type: "triangle", f0: 110 * w, f1: 70 * w, glide: 0.7, attack: 0.1, decay: 0.6, gain: 0.05 * g });
      return;
    }
    case "thorn-burn": {
      // The crackle; the rush of flame; what is left dropping.
      for (let i = 0; i < 22; i++) c.click(out, t + between(0, 0.5), between(900, 3600), between(0.05, 0.16) * g, between(0.003, 0.012), 3);
      c.burst(out, t, { freq: 500 * w, freq1: 2400 * w, q: 0.8, attack: 0.12, decay: 0.45, gain: 0.3 * g });
      c.burst(out, t, { type: "lowpass", freq: 260, q: 0.7, attack: 0.05, decay: 0.5, gain: 0.26 * g, brown: true });
      c.tone(out, t + 0.42, { f0: 88, f1: 44, glide: 0.14, attack: 0.005, decay: 0.2, gain: 0.2 * g });
      return;
    }
  }
};

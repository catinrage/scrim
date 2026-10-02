/**
 * Forces heard (the `field` cue, audio/cues-jumps.ts; the sim's `field` and `fieldEnd`, sim/forces/forces.ts), by
 * variant — a field's sound (its item's look: `SoundLook.field`) and its moment: `-open` as it begins to hold,
 * `-pop` as it ends.
 *
 * - **void** (a void pearl): open — the air goes out of the place: a sub note sinking and held under a slow beat, a
 *   breath of wind drawn in that rises all the while it holds (`amount`: how long, s), and a thin whine climbing
 *   toward its end; pop — the hold let go at once: a snap, the sub note leaping up and cut, a short glassy ring.
 *   (The blast that follows is the `explode` cue's.)
 */
import type { Recipe } from "./synth-kit";
import { wobble } from "./synth-kit";

/** The longest a field's hold is voiced (s): the cue's time, less its tail. */
const HOLD_MAX = 3.2;

export const field: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.03);
  switch (cue.variant) {
    case "void-open": {
      const hold = Math.min(HOLD_MAX, Math.max(0.6, cue.amount));
      // The air going out: a thud turned inside out, then the sub note held, two a few hertz apart beating.
      c.tone(out, t, { f0: 150 * w, f1: 41, glide: 0.35, attack: 0.03, decay: hold - 0.03, gain: 0.5 * g });
      c.tone(out, t + 0.05, { f0: 44.5, f1: 43, glide: hold, attack: 0.3, decay: hold - 0.4, gain: 0.3 * g });
      // The wind drawn in, rising for as long as it holds; the whine climbing to the end.
      c.burst(out, t, { freq: 240 * w, freq1: 1500 * w, q: 1.6, attack: hold * 0.85, decay: hold * 0.15, gain: 0.2 * g });
      c.tone(out, t + 0.2, { type: "sine", f0: 620 * w, f1: 2300 * w, glide: hold - 0.25, attack: hold - 0.4, decay: 0.12, gain: 0.035 * g, detune: 7 });
      c.click(out, t, 900 * w, 0.2 * g, 0.02, 2);
      return;
    }
    case "void-pop":
      c.click(out, t, 4200 * w, 0.4 * g, 0.006, 2);
      c.tone(out, t, { f0: 52, f1: 210 * w, glide: 0.05, attack: 0.002, decay: 0.07, gain: 0.5 * g });
      c.burst(out, t, { type: "highpass", freq: 1800, q: 0.7, attack: 0.001, decay: 0.05, gain: 0.3 * g });
      c.ring(out, t + 0.02, 1480 * w, [1, 1.62, 2.4], 0.45, 0.05 * g);
      return;
  }
};

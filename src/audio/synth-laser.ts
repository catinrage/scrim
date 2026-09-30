/**
 * The laser rifle's one-shots (Phase 4; its loops — the hum, the crackle, the sizzle — are beam-loops.ts): its
 * overheat, as its look says (`sound.overheat`: "vent"). Locking: a falling two-note warning chirp, a relay's clunk,
 * the vent BLASTING — a hard pressurised jet of steam (a sharp high hiss with a whistle in it) easing off into a long
 * breath — and the heat sink's fins ticking as they cool. Freeing: the charge coming back, a rising chime and a soft
 * click.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** A beam weapon's overheat: "lock" the chirp, the clunk and the vent's jet; "free" the charge's chime. */
export const vent: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.02);
  if (cue.variant === "free") {
    // The cell's charge coming back: a rising sine chime with its octave, then a soft relay click.
    c.tone(out, t, { f0: 620 * w, f1: 1320 * w, decay: 0.22, gain: 0.12 * g });
    c.tone(out, t + 0.05, { f0: 1240 * w, f1: 2640 * w, decay: 0.16, gain: 0.05 * g });
    c.ring(out, t + 0.2, 1980 * w, [1, 2.01], 0.35, 0.04 * g);
    c.click(out, t + 0.22, 3200 * w, 0.12 * g, 0.01, 3);
    return;
  }
  // The warning: two falling chirps.
  c.tone(out, t, { f0: 2400 * w, f1: 1700 * w, decay: 0.07, gain: 0.1 * g });
  c.tone(out, t + 0.09, { f0: 2000 * w, f1: 1300 * w, decay: 0.08, gain: 0.1 * g });
  // The relay cutting the cell out: a dull clunk.
  c.click(out, t + 0.05, 1300 * w, 0.3 * g, 0.03, 2);
  c.tone(out, t + 0.05, { f0: 160, f1: 80, decay: 0.08, gain: 0.16 * g });
  // The vent blasting: a hard jet (a sharp onset, high and bright, a whistle in it), then easing off into a long breath.
  c.burst(out, t + 0.07, { type: "highpass", freq: 4200, freq1: 2600, q: 0.7, attack: 0.008, decay: 0.55, gain: 0.46 * g });
  c.burst(out, t + 0.07, { freq: 7800, freq1: 5200, q: 3.2, attack: 0.01, decay: 0.4, gain: 0.16 * g });
  c.burst(out, t + 0.12, { type: "highpass", freq: 2600, freq1: 1500, q: 0.5, attack: 0.08, decay: 1.6, gain: 0.2 * g });
  // The heat sink's fins ticking as they cool.
  for (let i = 0; i < 6; i++) c.click(out, t + 0.45 + i * between(0.2, 0.42), between(4800, 7600), 0.045 * g, 0.004, 6);
};

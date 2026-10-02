/**
 * A blade that drinks, heard (the sim's `leech`, sim/melee/leech.ts; audio/cues-leech.ts), by variant — a leech's
 * sound (its item's look: `nature.leech.sound`) and its moment: `-take` at the wound as the blow lands, `-fill` at
 * the wielder as what was taken reaches it.
 *
 * - **blood**: take — the life drawn out of the wound: a wet tearing gasp, a breath sucked in through it, a low
 *   note sliding up and away after it (more of each the more was taken: `amount`, points); fill — it arrives: a soft
 *   double beat of a heart, a warm note swelling and settling a fifth down, a faint glassy shimmer over it.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

export const leech: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.04);
  // How much was taken, as a share of a body's whole health: a scratch is quieter than a killing blow.
  const k = Math.min(1, Math.max(0.35, cue.amount / 60));
  switch (cue.variant) {
    case "blood-take":
      // The wet tear, the breath drawn in through it, the note pulled away.
      for (let i = 0; i < 5; i++) c.burst(out, t + between(0, 0.05), { freq: between(700, 1700), q: 2.2, attack: 0.001, decay: between(0.012, 0.03), gain: between(0.06, 0.14) * g * k });
      c.burst(out, t + 0.01, { freq: 380 * w, freq1: 2400 * w, q: 1.7, attack: 0.16, decay: 0.07, gain: 0.26 * g * k });
      c.tone(out, t + 0.02, { type: "triangle", f0: 98 * w, f1: 294 * w, glide: 0.2, attack: 0.05, decay: 0.2, gain: 0.16 * g * k });
      c.tone(out, t + 0.02, { type: "sine", f0: 147 * w, f1: 440 * w, glide: 0.22, attack: 0.08, decay: 0.16, gain: 0.05 * g * k, detune: 11 });
      return;
    case "blood-fill":
      // The heart's double beat, the warm note settling, the shimmer.
      c.tone(out, t, { f0: 92, f1: 50, glide: 0.07, attack: 0.004, decay: 0.11, gain: 0.34 * g * k });
      c.tone(out, t + 0.13, { f0: 80, f1: 46, glide: 0.07, attack: 0.004, decay: 0.13, gain: 0.26 * g * k });
      c.tone(out, t, { type: "triangle", f0: 330 * w, f1: 220 * w, glide: 0.3, attack: 0.06, decay: 0.34, gain: 0.09 * g * k });
      c.ring(out, t + 0.04, 1760 * w, [1, 1.5, 2.01], 0.4, 0.022 * g * k);
      return;
  }
};

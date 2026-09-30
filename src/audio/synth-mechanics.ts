/**
 * The item mechanics' sounds (foundation P3c's `charge`, `busy` and `toggle`
 * events; Phase 3's guns), as each item's look says (client/looks
 * SoundLook): a revolver's hammer drawn back through its sear as its charge
 * builds; a fire selector's click; a suppressor's thread turning under the
 * off hand while it is screwed on or off, and the click of it seating.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";
import { shieldRaise } from "./synth-melee";

/** A revolver's hammer coming back over the charge (0.4 s): the trigger's take-up, the sear's ratchet, the cock. */
export const charge: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.03);
  // Take-up: a soft scrape of the trigger bar.
  c.burst(out, t, { freq: 2400 * w, freq1: 1800, q: 2.5, attack: 0.02, decay: 0.08, gain: 0.05 * g });
  // The cylinder turning under the hand: a faint tick part way.
  c.click(out, t + 0.14, 4200 * w, 0.08 * g, 0.006, 5);
  c.burst(out, t + 0.16, { freq: 1900 * w, freq1: 2300, q: 3, attack: 0.01, decay: 0.05, gain: 0.05 * g });
  // Cocked: a crisp two-part click just before the hammer falls.
  c.click(out, t + 0.33, 3300 * w, 0.26 * g, 0.01, 4);
  c.click(out, t + 0.345, 5200 * w, 0.14 * g, 0.006, 5);
  c.tone(out, t + 0.33, { f0: 820 * w, f1: 600, decay: 0.03, gain: 0.08 * g });
};

/**
 * A toggle, as its look says (`variant`): "click" a fire selector moved; "turn" a suppressor's thread turning for
 * `amount` s (a channel under way); "seat" the can seated (or off the last thread).
 */
export const toggle: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  // A riot shield brought up off the back (Phase 4: audio/synth-melee.ts).
  if (cue.variant === "shield") {
    shieldRaise(c, out, t, g);
    return;
  }
  if (cue.variant === "turn") {
    // Metal on metal, a dry scrape each quarter turn, the hand shifting between them.
    const span = Math.max(0.3, Math.min(cue.amount || 1, 1.3));
    const turns = Math.max(3, Math.round(span / 0.16));
    for (let i = 0; i < turns; i++) {
      const at = t + 0.08 + (i * (span - 0.2)) / turns + between(0, 0.02);
      c.burst(out, at, { freq: between(2600, 3400), freq1: between(1900, 2400), q: 3.2, attack: 0.012, decay: 0.07, gain: 0.07 * g });
      c.click(out, at + 0.05, between(4000, 5200), 0.05 * g, 0.005, 5);
    }
    c.burst(out, t, { type: "lowpass", freq: 1500, q: 0.5, attack: 0.03, decay: 0.12, gain: 0.05 * g });
    return;
  }
  if (cue.variant === "seat") {
    c.click(out, t, 2600 * wobble(0.03), 0.3 * g, 0.014, 4);
    c.tone(out, t, { f0: 700, f1: 520, decay: 0.04, gain: 0.12 * g });
    c.ring(out, t + 0.002, 3600, [1, 2.3], 0.08, 0.025 * g);
    return;
  }
  // A selector: a small detent, snapped.
  c.click(out, t, 3800 * wobble(0.03), 0.3 * g, 0.008, 5);
  c.click(out, t + 0.012, 2600, 0.12 * g, 0.006, 4);
};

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

/** How long a wrist's turn of a can on its thread takes (s), and how many thread ridges tick by in one. */
const TURN = 0.26;
const RIDGES = 6;

/**
 * A toggle, as its look says (`variant`): "click" a fire selector moved; "turn" a suppressor screwed along its
 * thread for `amount` s (a channel under way); "seat" the can seated (or off the last thread).
 */
export const toggle: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  // A riot shield brought up off the back (Phase 4: audio/synth-melee.ts).
  if (cue.variant === "shield") {
    shieldRaise(c, out, t, g);
    return;
  }
  if (cue.variant === "turn") {
    // A steel can turned on its thread, a wrist's turn at a time: a low gritty purr of metal on metal rising a little
    // as it turns, the thread's ridges ticking by under it, the hollow can ringing faintly; between turns the hand
    // lets go and takes hold again.
    const span = Math.max(0.4, Math.min(cue.amount || 1, 1.8));
    const turns = Math.max(3, Math.round(span / (TURN + 0.06)));
    const every = (span - 0.12) / turns;
    const len = Math.min(TURN, every * 0.8);
    for (let i = 0; i < turns; i++) {
      const at = t + 0.05 + i * every + between(0, 0.015);
      c.burst(out, at, { freq: between(820, 980), freq1: between(1250, 1500), q: 1.4, attack: 0.04, decay: len, gain: 0.065 * g });
      c.burst(out, at + 0.02, { freq: between(2100, 2500), q: 2.2, attack: 0.03, decay: len * 0.8, gain: 0.025 * g });
      for (let k = 0; k < RIDGES; k++) c.click(out, at + 0.02 + (k * len) / RIDGES + between(0, 0.008), between(1700, 2400), 0.045 * g, 0.005, 3);
      c.ring(out, at + 0.015, between(1250, 1380), [1, 2.76, 5.4], 0.11, 0.022 * g);
      c.burst(out, at + len + 0.015, { type: "lowpass", freq: 650, q: 0.7, attack: 0.008, decay: 0.05, gain: 0.04 * g });
    }
    return;
  }
  if (cue.variant === "seat") {
    c.click(out, t, 2600 * wobble(0.03), 0.3 * g, 0.014, 4);
    c.tone(out, t, { f0: 700, f1: 520, decay: 0.04, gain: 0.12 * g });
    c.ring(out, t + 0.002, 3600, [1, 2.3], 0.08, 0.025 * g);
    return;
  }
  // A selector: a firm detent snapped over — the lever's click, a clack through the receiver a beat after, a short
  // ring of the steel: small, but it cuts through the room.
  const w = wobble(0.03);
  c.click(out, t, 3500 * w, 0.55 * g, 0.009, 4);
  c.tone(out, t + 0.001, { f0: 1250 * w, f1: 820, decay: 0.03, gain: 0.16 * g });
  c.click(out, t + 0.016, 2300 * w, 0.34 * g, 0.012, 3);
  c.ring(out, t + 0.017, 3100 * w, [1, 2.4, 4.1], 0.06, 0.05 * g);
};

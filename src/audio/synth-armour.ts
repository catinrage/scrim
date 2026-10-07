/**
 * Body armour, heard (sim/armour/; the cues are audio/cues.ts' `armour`, `vest` and `thorns`):
 *
 * - **on**, **off** — a piece of armour put on or taken off: the hook-and-loop's tearing rasp, a strap cinched, a
 *   buckle's snap (off: the rasp, and the weight of it let down);
 * - **arming** — a blast vest's trigger held: its detonator's beeps, quickening and climbing over the hold's `amount`
 *   s until they run into one whine at the last — the room has that long to understand;
 * - **cancel** — let go first: two falling blips, the detonator standing down.
 *
 * No loops: every voice here is a one-shot that stops by itself.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The detonator's beeps: from this height to that (Hz), how many over the hold, how long each rings (s). */
const BEEP = { from: 1850, to: 2650, count: 9, decay: 0.045 } as const;

export const armour: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "arming": {
      // Beeps closing up on one another: the gaps shrink as the square of what is left.
      const hold = Math.max(0.2, cue.amount);
      for (let i = 0; i < BEEP.count; i++) {
        const u = i / (BEEP.count - 1);
        const at = hold * (1 - (1 - u) * (1 - u));
        c.tone(out, t + at, { type: "square", f0: BEEP.from + (BEEP.to - BEEP.from) * u, attack: 0.002, decay: BEEP.decay * (1 - 0.5 * u), gain: (0.06 + 0.05 * u) * g });
      }
      // The last of it: a thin whine climbing to the blast.
      c.tone(out, t + hold * 0.78, { type: "sine", f0: 2400, f1: 3600, glide: hold * 0.22, attack: hold * 0.2, decay: 0.06, gain: 0.07 * g });
      return;
    }
    case "cancel":
      c.tone(out, t, { type: "square", f0: 1600, f1: 1100, glide: 0.06, decay: 0.07, gain: 0.06 * g });
      c.tone(out, t + 0.1, { type: "square", f0: 1100, f1: 700, glide: 0.08, decay: 0.09, gain: 0.05 * g });
      return;
    default: {
      // Put on (or taken off): the hook-and-loop torn, a strap pulled through and cinched, a buckle's snap.
      const off = cue.variant === "off";
      c.burst(out, t, { type: "bandpass", freq: 3100 * wobble(0.08), freq1: 2200, q: 1.4, attack: 0.01, decay: 0.16, gain: 0.16 * g });
      c.burst(out, t + 0.05, { type: "bandpass", freq: 2600 * wobble(0.08), q: 1.2, attack: 0.008, decay: 0.12, gain: 0.12 * g });
      if (off) {
        c.burst(out, t + 0.2, { type: "lowpass", freq: 600, q: 0.7, attack: 0.004, decay: 0.12, gain: 0.2 * g, brown: true });
        return;
      }
      c.burst(out, t + 0.22, { type: "bandpass", freq: 1500, q: 2, attack: 0.02, decay: 0.08, gain: 0.08 * g });
      c.click(out, t + 0.33, between(2600, 3200), 0.24 * g, 0.008, 5);
      c.tone(out, t + 0.335, { type: "triangle", f0: 900 * wobble(0.04), f1: 620, decay: 0.03, gain: 0.05 * g });
    }
  }
};

/**
 * A plate that reflects, heard (the sim's `reflect`, sim/melee/reflect.ts; audio/cues-reflect.ts), by variant — a
 * mirror's sound (its item's look: `nature.mirror.sound`) and what it threw back: `-round` a bullet, `-pellet` one
 * of a shell's pellets (a spatter of them makes one sound), `-rocket` something that flies.
 *
 * - **ward**: round — a bright glass note struck and bent upward as the round leaves it, a zip of air after it, a
 *   faint second note a fifth above ringing on; pellet — the same, lighter and shorter; rocket — a deep bell
 *   under the glass note, the air of the thing turned round rushing off it.
 */
import type { Recipe } from "./synth-kit";
import { wobble } from "./synth-kit";

export const reflect: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.035);
  switch (cue.variant) {
    case "ward-round":
    case "ward-pellet": {
      const k = cue.variant === "ward-pellet" ? 0.6 : 1;
      c.click(out, t, 5600 * w, 0.3 * g * k, 0.005, 3);
      c.tone(out, t, { type: "sine", f0: 1568 * w, f1: 1760 * w, glide: 0.09, attack: 0.001, decay: 0.42 * k, gain: 0.2 * g * k });
      c.tone(out, t + 0.004, { type: "sine", f0: 2349 * w, f1: 2637 * w, glide: 0.09, attack: 0.001, decay: 0.28 * k, gain: 0.07 * g * k, detune: 6 });
      c.burst(out, t + 0.004, { freq: 5200 * w, freq1: 1700, q: 2.4, attack: 0.004, decay: 0.09, gain: 0.16 * g * k });
      return;
    }
    case "ward-rocket":
      c.click(out, t, 3800 * w, 0.34 * g, 0.008, 3);
      c.ring(out, t, 392 * w, [1, 2.0, 2.76, 4.07], 1.1, 0.16 * g);
      c.tone(out, t, { type: "sine", f0: 1175 * w, f1: 1397 * w, glide: 0.14, attack: 0.002, decay: 0.5, gain: 0.14 * g });
      c.burst(out, t + 0.01, { freq: 700 * w, freq1: 3600 * w, q: 1.2, attack: 0.06, decay: 0.28, gain: 0.3 * g });
      c.tone(out, t, { f0: 150, f1: 62, glide: 0.2, attack: 0.003, decay: 0.26, gain: 0.3 * g });
      return;
  }
};

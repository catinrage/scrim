/**
 * A plate that reflects, heard (the sim's `reflect`, sim/melee/reflect.ts; audio/cues-reflect.ts), by variant — a
 * mirror's sound (its item's look: `nature.mirror.sound`) and what it threw back: `-round` a bullet, `-pellet` one
 * of a shell's pellets (a spatter of them makes one sound), `-rocket` something that flies, `-break` the mirror
 * giving way as it throws its last one back.
 *
 * - **ward**: round — a bright glass note struck and bent upward as the round leaves it, a zip of air after it, a
 *   faint second note a fifth above ringing on; pellet — the same, lighter and shorter; rocket — a deep bell
 *   under the glass note, the air of the thing turned round rushing off it; break — the note cracking: a sharp
 *   snap, a falling run of glass chimes as its pieces come down, a low sigh under them.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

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
    case "ward-break":
      c.click(out, t, 6400 * w, 0.5 * g, 0.006, 2);
      c.burst(out, t, { type: "highpass", freq: 2400, q: 0.7, attack: 0.001, decay: 0.12, gain: 0.4 * g });
      for (let i = 0; i < 9; i++) c.tone(out, t + 0.03 + i * between(0.045, 0.07), { type: "sine", f0: between(1300, 3400) * (1 - i * 0.05), attack: 0.001, decay: between(0.12, 0.3), gain: between(0.04, 0.09) * g });
      c.tone(out, t + 0.02, { type: "triangle", f0: 392 * w, f1: 147 * w, glide: 0.6, attack: 0.02, decay: 0.6, gain: 0.1 * g });
      return;
  }
};

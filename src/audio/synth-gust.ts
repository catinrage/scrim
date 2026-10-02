/**
 * A gust of wind heard (the elements; synthesized, as every sound in the game): `gust` — a fan's beat: the snap of
 * its leaf thrown open, the air it drives off in a broad rush that swells and falls away down the cone, and the
 * flutter of what it leaves behind. `amount`: how much it moved (0: nothing in its way — a lighter beat; more: a
 * fuller rush).
 */
import { between, wobble, type Recipe } from "./synth-kit";

export const gust: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const full = 0.8 + 0.2 * Math.min(1, Math.max(0, cue.amount));
  const w = wobble(0.08);
  // The leaf snapping open: paper and ribs.
  c.burst(out, t, { type: "highpass", freq: 2600 * w, q: 0.7, attack: 0.0008, decay: 0.022, gain: 0.3 * g });
  c.click(out, t + 0.004, 1500 * w, 0.16 * g, 0.012, 1.4);
  // The rush: a body of air swelling and sweeping down as it leaves, a breath of hiss over it.
  c.burst(out, t + 0.01, { type: "lowpass", freq: 1500 * w, freq1: 420, q: 0.6, attack: 0.045, decay: 0.42, gain: 0.62 * g * full, brown: true });
  c.burst(out, t + 0.02, { freq: 900 * w, freq1: 2100, q: 0.9, attack: 0.07, decay: 0.3, gain: 0.26 * g * full });
  c.burst(out, t + 0.03, { type: "highpass", freq: 3400, freq1: 2200, q: 0.6, attack: 0.06, decay: 0.36, gain: 0.1 * g * full });
  // The flutter after it: the air settling in two or three soft puffs.
  let at = t + 0.24;
  for (let i = 0; i < 3; i++) {
    c.burst(out, at, { type: "lowpass", freq: between(500, 800), freq1: 300, q: 0.6, attack: 0.02, decay: between(0.07, 0.11), gain: (0.13 - 0.035 * i) * g, brown: true });
    at += between(0.07, 0.1);
  }
};

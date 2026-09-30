/**
 * The mortar's sounds (the emplacements; audio/cues.ts):
 *
 * - `mortar` "fire" — a shell dropped down the tube: the fins' clank on the way down (a struck steel tube's inharmonic
 *   ring), then the THOOMP as it strikes the firing pin — a deep falling thump, a low whump of air out of the muzzle
 *   and the ground answering in a rumble — with the tube ringing faintly after.
 * - `whistle` — a shell coming down (the sim's `incoming`, `amount` its eta, s): the classic falling whistle, a pure
 *   tone sliding down over the last seconds of its flight, louder as it comes, a rush of air under it, cut off as it
 *   lands (the blast is the `explode` cue's).
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** How long before the thoomp the fins clank down the tube (s). */
export const TUBE_DROP = 0.07;

export const mortar: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const p = wobble(0.03);
  // The fins clanking down the tube.
  c.ring(out, t, 620 * p, [1, 1.71, 2.63, 3.9], 0.32, 0.1 * g);
  c.click(out, t, 3800 * p, 0.12 * g, 0.012, 3);
  const b = t + TUBE_DROP;
  // The thoomp: the pin, the charge, the air pushed out of the muzzle.
  c.tone(out, b, { type: "sine", f0: 96 * p, f1: 28, glide: 0.34, attack: 0.004, decay: 0.55, gain: 1.05 * g });
  c.tone(out, b, { type: "triangle", f0: 160 * p, f1: 55, glide: 0.18, attack: 0.003, decay: 0.26, gain: 0.35 * g });
  c.burst(out, b, { type: "lowpass", freq: 900 * p, freq1: 140, q: 0.7, attack: 0.004, decay: 0.42, gain: 0.85 * g });
  c.burst(out, b, { freq: 2400 * p, freq1: 600, q: 1.1, attack: 0.002, decay: 0.09, gain: 0.28 * g });
  // The ground and the air answering, and the tube ringing on.
  c.burst(out, b + 0.03, { type: "lowpass", freq: 260, freq1: 60, q: 0.6, attack: 0.05, decay: 1.4, gain: 0.3 * g, brown: true });
  c.ring(out, b + 0.02, 410 * p, [1, 2.76, 5.4], 0.9, 0.035 * g);
};

export const whistle: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const eta = Math.max(0.4, cue.amount);
  const p = wobble(0.05);
  const hi = 1450 * p;
  const lo = between(380, 460) * p;
  // The whistle falling, swelling as it comes; a thinner twin a fifth up; the air rushing under it.
  c.tone(out, t, { type: "sine", f0: hi, f1: lo, glide: eta, attack: eta * 0.94, decay: 0.08, gain: 0.34 * g });
  c.tone(out, t, { type: "sine", f0: hi * 1.5, f1: lo * 1.5, glide: eta, attack: eta * 0.94, decay: 0.06, gain: 0.07 * g, detune: 7 });
  c.burst(out, t, { freq: 3200 * p, freq1: 900, q: 2.2, attack: eta * 0.95, decay: 0.07, gain: 0.12 * g });
};

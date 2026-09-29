/**
 * The heavy guns' own one-shots (the Phase 3 heavies; their loops are
 * spin-loops.ts): an overheat, as its look says (`sound.overheat`: "steam") —
 * locking, the hot barrels' hiss of steam over a sharp metallic tick of
 * stressed steel and the motor's relay clunking out, a crackle as it cools;
 * freeing, the relay's click back and a small ping — and a machine gun's feed
 * cover slammed shut to end its reload (the reload's `cover` stage).
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** An overheat: "lock" the hiss, the tick and the relay; "free" the relay back and a ping. */
export const overheat: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.03);
  if (cue.variant === "free") {
    c.click(out, t, 2600 * w, 0.2 * g, 0.012, 3);
    c.ring(out, t + 0.03, 2300 * w, [1, 2.4], 0.25, 0.035 * g);
    return;
  }
  // The relay cutting the motor: a dull clunk.
  c.click(out, t, 1400 * w, 0.32 * g, 0.03, 2);
  c.tone(out, t, { f0: 180, f1: 90, decay: 0.08, gain: 0.18 * g });
  // Stressed steel: a bright tick and a short ring.
  c.click(out, t + 0.04, 5600 * w, 0.18 * g, 0.006, 6);
  c.ring(out, t + 0.04, 3900 * w, [1, 2.7, 4.1], 0.3, 0.04 * g);
  // The steam's hiss: a hard onset, then a long falling breath.
  c.burst(out, t + 0.02, { type: "highpass", freq: 3600, freq1: 2400, q: 0.6, attack: 0.03, decay: 1.9, gain: 0.3 * g });
  c.burst(out, t + 0.05, { freq: 7400, freq1: 5200, q: 1.4, attack: 0.05, decay: 1.4, gain: 0.12 * g });
  // It ticks as it cools.
  for (let i = 0; i < 5; i++) c.click(out, t + 0.5 + i * between(0.25, 0.45), between(4200, 6800), 0.05 * g, 0.004, 6);
};

/** A machine gun's feed cover slammed shut on its fresh belt: a heavy steel clack and the latch, a rattle in the box. */
export function coverSlam(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const w = wobble(0.03);
  c.click(out, t, 2300 * w, 0.52 * g, 0.022, 2.5);
  c.tone(out, t, { f0: 420 * w, f1: 260, decay: 0.07, gain: 0.26 * g });
  c.ring(out, t + 0.002, 1800 * w, [1, 2.3, 3.6], 0.18, 0.05 * g);
  c.click(out, t + 0.05, 3900 * w, 0.2 * g, 0.008, 5);
  c.burst(out, t + 0.07, { freq: 2600, freq1: 1800, q: 2, attack: 0.01, decay: 0.12, gain: 0.07 * g });
}

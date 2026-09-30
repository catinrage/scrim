/**
 * The drone's one-shot sounds (docs/tracks/drone.md; audio/cues.ts, the `drone` event): its rotors' steady whine is a
 * loop (audio/drone-loops.ts). By `variant` — the event's `what`:
 *
 * - "launch" — the motors arming (two quick rising chirps, the ESCs' beeps) and the rotors spinning up: a whine
 *   climbing from a growl to its hover pitch, a rush of air under it;
 * - "drop" — the clamp's servo whirring open and the latch's snap as the grenade goes;
 * - "empty" — the servo whirring on nothing: a dry double tick;
 * - "down" — rounds cracking into the airframe: a plastic crack, a motor stalling with a sick whine;
 * - "crash" — the airframe breaking on the ground: a crunch of plastic and carbon, a small bang as its battery goes,
 *   the sizzle of sparks, bits skittering away;
 * - "lost" — the link dropping: a burst of hiss (heard in the pilot's head, the feed's static);
 * - "land", "dock" — the rotors winding down to nothing, and the soft tick of its legs on the ground.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

export const drone: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const p = wobble(0.04);
  switch (cue.variant) {
    case "launch": {
      c.tone(out, t, { type: "square", f0: 1760 * p, attack: 0.002, decay: 0.07, gain: 0.05 * g });
      c.tone(out, t + 0.1, { type: "square", f0: 2350 * p, attack: 0.002, decay: 0.07, gain: 0.05 * g });
      c.tone(out, t + 0.22, { type: "sawtooth", f0: 60 * p, f1: 205 * p, glide: 0.55, attack: 0.05, decay: 0.9, gain: 0.16 * g });
      c.tone(out, t + 0.22, { type: "triangle", f0: 120 * p, f1: 410 * p, glide: 0.5, attack: 0.05, decay: 0.8, gain: 0.08 * g });
      c.burst(out, t + 0.3, { freq: 900, freq1: 2200, q: 0.8, attack: 0.25, decay: 0.8, gain: 0.12 * g });
      return;
    }
    case "drop": {
      c.tone(out, t, { type: "square", f0: 480 * p, f1: 620 * p, glide: 0.08, attack: 0.004, decay: 0.09, gain: 0.05 * g });
      c.click(out, t + 0.09, 3200 * p, 0.3 * g, 0.018, 3);
      c.ring(out, t + 0.09, 1900 * p, [1, 2.4], 0.12, 0.04 * g);
      return;
    }
    case "empty": {
      c.tone(out, t, { type: "square", f0: 480 * p, f1: 620 * p, glide: 0.08, attack: 0.004, decay: 0.09, gain: 0.04 * g });
      c.click(out, t + 0.1, 2400 * p, 0.12 * g, 0.01, 4);
      c.click(out, t + 0.16, 2400 * p, 0.1 * g, 0.01, 4);
      return;
    }
    case "down": {
      c.click(out, t, 2600 * p, 0.5 * g, 0.02, 2);
      c.burst(out, t, { freq: 3200 * p, freq1: 1400, q: 1.2, attack: 0.001, decay: 0.08, gain: 0.35 * g });
      c.tone(out, t + 0.02, { type: "sawtooth", f0: 230 * p, f1: 90 * p, glide: 0.9, attack: 0.01, decay: 1.1, gain: 0.12 * g });
      return;
    }
    case "crash": {
      // The crunch, the battery's pop, the sparks' sizzle, bits skittering.
      c.burst(out, t, { type: "lowpass", freq: 1800 * p, freq1: 300, q: 0.8, attack: 0.002, decay: 0.2, gain: 0.7 * g });
      c.click(out, t, 4200 * p, 0.45 * g, 0.03, 1.5);
      c.tone(out, t + 0.03, { type: "sine", f0: 150 * p, f1: 45, glide: 0.2, attack: 0.003, decay: 0.3, gain: 0.55 * g });
      c.burst(out, t + 0.05, { type: "lowpass", freq: 700, freq1: 120, q: 0.7, attack: 0.004, decay: 0.5, gain: 0.45 * g, brown: true });
      c.burst(out, t + 0.08, { type: "highpass", freq: 5200, q: 0.7, attack: 0.02, decay: 0.9, gain: 0.08 * g });
      for (let i = 0; i < 4; i++) c.click(out, t + 0.12 + i * between(0.05, 0.11), between(2800, 5200), between(0.05, 0.12) * g, 0.012, 4);
      return;
    }
    case "lost": {
      c.burst(out, t, { type: "bandpass", freq: 3000, freq1: 2200, q: 0.4, attack: 0.005, decay: 0.7, gain: 0.3 * g });
      c.tone(out, t, { type: "square", f0: 880, attack: 0.002, decay: 0.12, gain: 0.03 * g });
      return;
    }
    case "land":
    case "dock": {
      c.tone(out, t, { type: "sawtooth", f0: 205 * p, f1: 40 * p, glide: 1.2, attack: 0.01, decay: 1.3, gain: 0.08 * g });
      c.click(out, t + 0.02, 1500 * p, 0.12 * g, 0.015, 3);
      return;
    }
  }
};

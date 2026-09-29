/**
 * The portal gun's sounds (the `portal` cue, audio/cues.ts; docs/tracks/
 * portal.md), by variant; `amount` is the portal's end (0 blue — brighter,
 * higher; 1 orange — warmer, lower):
 *
 * - "fire": a bolt leaving the emitter — a snapped click, a bright glide
 *   falling an octave and a half with a detuned twin under it, a breath of
 *   air torn after it;
 * - "open": a portal opening on a wall — a deep swell that blooms up, a
 *   shimmer of partials ringing on, the air sucked in round its rim;
 * - "close": one closing — a short falling "fwup";
 * - "fizzle": a bolt that found no wall to open on — a crackle of sparks
 *   and a buzzing tone dropping away;
 * - "transit": something passing through — a rushing whoosh, a low thump
 *   and a glassy chime.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** Pitch of an end: blue sings higher than orange. */
const pitchOf = (end: number): number => (end === 1 ? 0.78 : 1);

export const portal: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const p = pitchOf(cue.amount) * wobble(0.025);
  switch (cue.variant) {
    case "fire": {
      c.click(out, t, 5200 * p, 0.2 * g, 0.008, 3);
      c.tone(out, t, { type: "sine", f0: 1650 * p, f1: 560 * p, glide: 0.2, attack: 0.004, decay: 0.24, gain: 0.34 * g });
      c.tone(out, t, { type: "triangle", f0: 830 * p, f1: 270 * p, glide: 0.22, attack: 0.006, decay: 0.26, gain: 0.2 * g, detune: 14 });
      c.tone(out, t + 0.01, { type: "sawtooth", f0: 3300 * p, f1: 1400 * p, glide: 0.08, attack: 0.002, decay: 0.07, gain: 0.03 * g });
      c.burst(out, t + 0.02, { freq: 3200 * p, freq1: 700, q: 1.3, attack: 0.015, decay: 0.2, gain: 0.12 * g });
      return;
    }
    case "open": {
      c.tone(out, t, { type: "sine", f0: 62 * p, f1: 118 * p, glide: 0.35, attack: 0.06, decay: 0.62, gain: 0.5 * g });
      c.tone(out, t + 0.02, { type: "triangle", f0: 240 * p, f1: 410 * p, glide: 0.3, attack: 0.05, decay: 0.5, gain: 0.14 * g, detune: -9 });
      c.burst(out, t, { freq: 380 * p, freq1: 2600 * p, q: 1.6, attack: 0.12, decay: 0.34, gain: 0.26 * g });
      c.ring(out, t + 0.1, 880 * p, [1, 1.5, 2.01, 3.02], 0.9, 0.06 * g);
      c.click(out, t + 0.01, 1600 * p, 0.12 * g, 0.02, 2);
      return;
    }
    case "close":
      c.tone(out, t, { type: "sine", f0: 520 * p, f1: 110 * p, glide: 0.18, attack: 0.01, decay: 0.24, gain: 0.26 * g });
      c.burst(out, t, { type: "lowpass", freq: 1800 * p, freq1: 300, q: 0.8, attack: 0.02, decay: 0.18, gain: 0.18 * g });
      return;
    case "fizzle": {
      for (let i = 0; i < 7; i++) c.click(out, t + between(0, 0.22), between(2600, 6800), between(0.06, 0.16) * g, between(0.004, 0.012), 3);
      c.tone(out, t, { type: "sawtooth", f0: 940 * p, f1: 150 * p, glide: 0.3, attack: 0.005, decay: 0.32, gain: 0.07 * g });
      c.burst(out, t, { freq: 2200 * p, freq1: 500, q: 2.2, attack: 0.01, decay: 0.26, gain: 0.14 * g });
      return;
    }
    case "transit": {
      c.burst(out, t, { freq: 320, freq1: 2900 * p, q: 1.2, attack: 0.05, decay: 0.16, gain: 0.3 * g });
      c.burst(out, t + 0.12, { freq: 2600 * p, freq1: 420, q: 1.0, attack: 0.02, decay: 0.24, gain: 0.2 * g });
      c.tone(out, t + 0.04, { type: "sine", f0: 96 * p, f1: 48, glide: 0.2, attack: 0.01, decay: 0.26, gain: 0.34 * g });
      c.ring(out, t + 0.05, 1320 * p, [1, 1.5, 2.25], 0.55, 0.05 * g);
      return;
    }
  }
};

/**
 * Batch 4 building audio recipes (audio/synth-build.ts; audio/cues-build.ts):
 *
 * - **gen-on** — a diesel generator catching and settling into its low idle;
 * - **camera-spot** — a crisp electronic surveillance lock chirp;
 * - **listener-ping** — a soft acoustic sonar ping when hostile steps or shots are heard.
 */
import type { Recipe } from "./synth-kit";
import { wobble } from "./synth-kit";

export const INTEL_SOUNDS: Readonly<Record<string, Recipe>> = {
  "gen-on": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.04);
    // Starter crank and engine catching into a low rumble.
    c.tone(out, t, { type: "sawtooth", f0: 46 * w, f1: 72 * w, glide: 0.24, attack: 0.015, decay: 0.35, gain: 0.24 * g });
    c.tone(out, t + 0.14, { type: "triangle", f0: 116 * w, f1: 116 * w, attack: 0.04, decay: 0.26, gain: 0.12 * g });
    c.burst(out, t, { type: "lowpass", freq: 320 * w, q: 1.2, attack: 0.01, decay: 0.22, gain: 0.18 * g });
  },
  "camera-spot": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    // Two quick ascending electronic pips (servo lock + sensor alert).
    c.tone(out, t, { type: "sine", f0: 1480 * w, f1: 1520 * w, attack: 0.002, decay: 0.055, gain: 0.18 * g });
    c.tone(out, t + 0.075, { type: "sine", f0: 1960 * w, f1: 2020 * w, attack: 0.002, decay: 0.07, gain: 0.22 * g });
    c.click(out, t, 3100 * w, 0.1 * g, 0.006, 5);
  },
  "listener-ping": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    // Soft hollow sonar ping.
    c.tone(out, t, { type: "sine", f0: 940 * w, f1: 880 * w, glide: 0.12, attack: 0.004, decay: 0.22, gain: 0.16 * g });
    c.tone(out, t, { type: "triangle", f0: 1880 * w, f1: 1840 * w, attack: 0.002, decay: 0.08, gain: 0.06 * g });
  },
  "stack-puff": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.05);
    // Pressurised chimney hiss as a fresh smoke billow vents.
    c.burst(out, t, { freq: 620 * w, freq1: 240 * w, q: 0.9, attack: 0.04, decay: 0.42, gain: 0.22 * g });
    c.tone(out, t, { type: "sine", f0: 120 * w, f1: 72 * w, glide: 0.18, attack: 0.01, decay: 0.18, gain: 0.12 * g });
  },
  "beacon-spawn": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.02);
    // Rising harmonic respawn chime.
    c.tone(out, t, { type: "triangle", f0: 440 * w, f1: 660 * w, glide: 0.12, attack: 0.005, decay: 0.24, gain: 0.2 * g });
    c.tone(out, t + 0.08, { type: "sine", f0: 880 * w, f1: 1320 * w, glide: 0.14, attack: 0.005, decay: 0.28, gain: 0.16 * g });
  },
  "ward-pulse": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.02);
    // Crystalline runic shimmer chord.
    c.ring(out, t, 520 * w, [1, 1.5, 2.0], 0.35, 0.14 * g);
    c.tone(out, t, { type: "sine", f0: 780 * w, f1: 790 * w, attack: 0.02, decay: 0.3, gain: 0.1 * g });
  },
  "mirror-beam": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    // Focused solar lens flare chime.
    c.tone(out, t, { type: "sine", f0: 1120 * w, f1: 1480 * w, glide: 0.1, attack: 0.005, decay: 0.22, gain: 0.15 * g });
    c.ring(out, t + 0.02, 1680 * w, [1, 1.25], 0.24, 0.08 * g);
  },
  "obelisk-pulse": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.04);
    // Deep resonant ossuary thrum + eerie overtone.
    c.tone(out, t, { type: "sawtooth", f0: 86 * w, f1: 58 * w, glide: 0.28, attack: 0.02, decay: 0.42, gain: 0.18 * g });
    c.ring(out, t + 0.02, 240 * w, [1, 2.1, 3.3], 0.4, 0.1 * g);
  },
};

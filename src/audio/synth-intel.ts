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
};

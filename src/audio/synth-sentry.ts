/**
 * What a sentry sounds like besides its gun (Buildings, batch 2: sim/build/work-sentry.ts; the cues:
 * audio/cues-build.ts) — variants of the `build` cue, by what the sentry says (its gun's shots are its item look's
 * voice, as any gun's):
 *
 * - **sentry-alert** — it has made a target out: its servo snapping round, and two rising beeps;
 * - **sentry-empty** — its belt has run out: the bolt falling on an empty tray, a low double tone;
 * - **sentry-loaded** — restocked: the belt dragged over the feed, the cover slapped down, one bright beep.
 *
 * Small sounds: a turret is heard as far as a builder's hammer (the cue's reach), its gun much further.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** A short electronic beep at `f` Hz: a square's edge, softened. */
function beep(c: Parameters<Recipe>[0], out: AudioNode, t: number, f: number, g: number, decay = 0.05): void {
  c.tone(out, t, { type: "square", f0: f, attack: 0.002, decay, gain: 0.045 * g });
  c.tone(out, t, { f0: f, attack: 0.002, decay: decay * 1.3, gain: 0.07 * g });
}

/** A servo turning for `time` s: its gears' whine rising, the motor's grain under it. */
function servo(c: Parameters<Recipe>[0], out: AudioNode, t: number, g: number, time: number): void {
  const k = wobble(0.06);
  c.burst(out, t, { freq: 620 * k, freq1: 1500 * k, q: 7, attack: 0.012, decay: time, gain: 0.2 * g });
  c.tone(out, t, { type: "sawtooth", f0: 190 * k, f1: 330 * k, attack: 0.01, decay: time, gain: 0.035 * g });
}

export const SENTRY_SOUNDS: Readonly<Record<string, Recipe>> = {
  "sentry-alert": (c, out, t, cue) => {
    const g = cue.gain;
    servo(c, out, t, g, 0.16);
    c.click(out, t + 0.15, 2300, 0.14 * g, 0.008, 5);
    beep(c, out, t + 0.04, 1560, g);
    beep(c, out, t + 0.13, 2080, g, 0.07);
  },
  "sentry-empty": (c, out, t, cue) => {
    const g = cue.gain;
    // The bolt on an empty tray.
    c.click(out, t, 1700 * wobble(0.05), 0.4 * g, 0.012, 3);
    c.tone(out, t, { f0: 190, f1: 110, decay: 0.05, gain: 0.2 * g });
    c.ring(out, t + 0.002, between(700, 820), [1, 2.4], 0.07, 0.05 * g);
    beep(c, out, t + 0.16, 520, g, 0.08);
    beep(c, out, t + 0.3, 520, g, 0.11);
  },
  "sentry-loaded": (c, out, t, cue) => {
    const g = cue.gain;
    // The belt dragged over the feed, link by link.
    for (let i = 0; i < 4; i++) c.click(out, t + i * between(0.035, 0.05), between(2600, 3400), (0.16 * g) / (1 + i * 0.15), 0.006, 5);
    // The cover slapped down.
    c.burst(out, t + 0.22, { type: "lowpass", freq: 900, q: 0.9, attack: 0.001, decay: 0.045, gain: 0.42 * g });
    c.tone(out, t + 0.22, { f0: 230, f1: 130, decay: 0.05, gain: 0.2 * g });
    c.ring(out, t + 0.222, between(980, 1150), [1, 2.76], 0.1, 0.05 * g);
    beep(c, out, t + 0.36, 1900, g, 0.09);
  },
};

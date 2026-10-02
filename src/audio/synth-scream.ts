/**
 * A scream heard (sound: a horn blown — synthesized, as every sound in the game): the `scream` cue, by variant.
 *
 * - **banshee** — a war horn that screams. Under it the horn itself: a low brass blare, three reeds a fifth and an
 *   octave apart swelling in, a sub note for the weight in the chest. Over it the shriek: a voice that leaps up
 *   through an octave in a tenth of a second and then falls, slowly, all the way down its breath, wavering as it
 *   goes (the fall is sung in overlapping beats, each swelling and sinking: it holds its level, it does not die at
 *   once) — two rough reeds a few cents apart (they beat: the tremor in it), a third a semitone off them (the
 *   tearing), and its ghost an octave and a half up; given a throat by bands of breath at a scream's own resonances,
 *   open at its top and closing as it falls; and the air it tears: a hiss that rips out with it and a body of low
 *   wind rolling away after.
 * - **bat** — something batted back by it: a flat hard slap of air, and the knock of the thing itself turned round.
 */
import { wobble, type Recipe } from "./synth-kit";

/** s the shriek takes to leap up, and to fall away after — in so many overlapping beats (the waver in it). */
export const SCREAM = { leap: 0.11, fall: 0.95, beats: 5 } as const;
/** Where the shriek starts, where it leaps to and where it has fallen to (Hz). */
export const SHRIEK = { from: 560, top: 1240, to: 610 } as const;

export const scream: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "bat") {
    const w = wobble(0.08);
    c.burst(out, t, { type: "lowpass", freq: 1900 * w, freq1: 500, q: 0.7, attack: 0.002, decay: 0.09, gain: 0.5 * g });
    c.click(out, t, 3100 * w, 0.3 * g, 0.008, 1.5);
    c.tone(out, t, { f0: 240 * w, f1: 95, glide: 0.07, attack: 0.002, decay: 0.12, gain: 0.34 * g });
    return;
  }
  const w = wobble(0.025);
  const { leap, fall, beats } = SCREAM;
  // The horn: a brass blare swelling in under everything and held as long as the scream, and the weight under that.
  for (let k = 0; k < 3; k++) {
    const at = t + k * 0.3;
    const level = 1 - k * 0.22;
    for (const [ratio, gain] of [
      [1, 0.2],
      [1.5, 0.13],
      [2, 0.1],
    ] as const) {
      c.tone(out, at, { type: "sawtooth", f0: 98 * ratio * w, f1: 102 * ratio * w, glide: 0.4, attack: k === 0 ? 0.04 : 0.12, decay: 0.5, gain: gain * level * g, detune: ratio * 5 });
    }
  }
  c.tone(out, t, { f0: 62, f1: 47, glide: 0.6, attack: 0.03, decay: 1.0, gain: 0.36 * g });
  c.burst(out, t, { type: "lowpass", freq: 260, freq1: 120, q: 0.7, attack: 0.04, decay: 0.9, gain: 0.3 * g, brown: true });
  // One breath of the voice from f0 to f1: two reeds a few cents apart (they beat: the tremor in it), a third a
  // semitone off (the tearing), a ghost an octave and a half up.
  const voice = (at: number, f0: number, f1: number, glide: number, attack: number, decay: number, level: number): void => {
    c.tone(out, at, { type: "sawtooth", f0, f1, glide, attack, decay, gain: 0.1 * level * g, detune: -16 });
    c.tone(out, at, { type: "sawtooth", f0, f1, glide, attack, decay, gain: 0.1 * level * g, detune: 19 });
    c.tone(out, at, { type: "sawtooth", f0: f0 * 1.059, f1: f1 * 1.059, glide, attack, decay, gain: 0.048 * level * g });
    c.tone(out, at, { type: "triangle", f0: f0 * 2.97, f1: f1 * 2.97, glide, attack, decay, gain: 0.03 * level * g });
  };
  // Its throat at the same moment: breath at a scream's three resonances, a little higher the higher the voice is.
  const throat = (at: number, open: number, attack: number, decay: number, level: number): void => {
    for (const [freq, q, gain] of [
      [900, 5, 0.3],
      [1900, 7, 0.24],
      [3300, 8, 0.13],
    ] as const) {
      c.burst(out, at, { freq: freq * open * w, freq1: freq * open * 0.94 * w, q, attack, decay, gain: gain * level * g });
    }
  };
  // The leap: up through an octave in a tenth of a second.
  voice(t, SHRIEK.from * w, SHRIEK.top * w, leap, 0.012, leap + 0.06, 1);
  throat(t, 0.85, 0.01, leap + 0.08, 1);
  // The fall: the long way down its breath, in overlapping beats — each swells and sinks, so the wail wavers and
  // holds its level instead of dying at once.
  const step = fall / beats;
  const ratio = Math.pow(SHRIEK.to / SHRIEK.top, 1 / beats);
  for (let k = 0; k < beats; k++) {
    const f0 = SHRIEK.top * Math.pow(ratio, k) * w;
    const level = 1 - 0.55 * (k / (beats - 1)) ** 2;
    voice(t + leap * 0.7 + k * step, f0, f0 * Math.pow(ratio, 1.7), step * 1.7, k === 0 ? 0.03 : step * 0.45, step * 1.9, 0.95 * level);
    throat(t + leap * 0.7 + k * step, 1.25 - 0.4 * (k / (beats - 1)), step * 0.4, step * 1.8, 0.9 * level);
  }
  // The air torn out with it, and the wind rolling away after.
  c.burst(out, t, { type: "highpass", freq: 4200, freq1: 2600, q: 0.6, attack: 0.02, decay: 0.7, gain: 0.16 * g });
  c.burst(out, t + 0.12, { type: "lowpass", freq: 900, freq1: 220, q: 0.6, attack: 0.12, decay: 0.95, gain: 0.26 * g, brown: true });
};

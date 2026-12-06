/**
 * Water heard (surfaces; synthesized, as every sound in the game): `water` by variant —
 *
 * - "burst" — an orb of it breaking where it lands (its look's `sound.burst`): the skin giving with a deep, wet slap,
 *   a column of water thrown up — a wash of spray that swells and falls away — and its drops pattering back down
 *   over the next second, each a small bright plip;
 * - "quench" — a fire put out (an area with flames ending smothered: by water, by frost, by smoke): the hiss of its
 *   steam, sharp at first and trailing off, a few spits in it.
 */
import { between, wobble, type Recipe } from "./synth-kit";
import type { AudioCore } from "./engine";

/** A drop landing in water: a tiny tone that chirps up, and the tick of its splash. */
function plip(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const f = between(700, 1900);
  c.tone(out, t, { f0: f, f1: f * between(1.5, 2.1), glide: 0.035, attack: 0.002, decay: between(0.03, 0.06), gain: 0.05 * g });
  c.burst(out, t, { type: "highpass", freq: 3600, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.035 * g });
}

export const water: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "stroke") {
    const w = wobble(0.08);
    c.burst(out, t, { freq: 520 * w, freq1: 280, q: 1.4, attack: 0.015, decay: 0.22, gain: 0.34 * g });
    c.burst(out, t + 0.04, { type: "highpass", freq: 1400 * w, q: 0.7, attack: 0.01, decay: 0.16, gain: 0.16 * g });
    return;
  }
  if (cue.variant === "plunk") {
    const w = wobble(0.08);
    c.tone(out, t, { f0: 360 * w, f1: 720 * w, glide: 0.06, attack: 0.002, decay: 0.09, gain: 0.24 * g });
    c.burst(out, t + 0.01, { freq: 1200 * w, q: 1.6, attack: 0.003, decay: 0.09, gain: 0.18 * g });
    return;
  }
  if (cue.variant === "sunk") {
    const w = wobble(0.08);
    c.tone(out, t, { f0: 140 * w, f1: 48, glide: 0.35, attack: 0.005, decay: 0.42, gain: 0.45 * g });
    c.burst(out, t, { type: "lowpass", freq: 900 * w, q: 0.8, attack: 0.006, decay: 0.5, gain: 0.55 * g });
    c.burst(out, t + 0.06, { freq: 1800 * w, freq1: 700, q: 1.2, attack: 0.02, decay: 0.45, gain: 0.28 * g });
    return;
  }
  if (cue.variant === "quench") {
    // Steam off a fire going out: a hiss that bites and trails away, the water spitting on what is left of it.
    c.burst(out, t, { type: "highpass", freq: 5200 * wobble(0.08), freq1: 2600, q: 0.6, attack: 0.012, decay: 0.95, gain: 0.3 * g });
    c.burst(out, t + 0.01, { freq: 2100, freq1: 900, q: 0.8, attack: 0.03, decay: 0.6, gain: 0.14 * g });
    for (let i = 0; i < 6; i++) c.burst(out, t + between(0.03, 0.6), { freq: between(2400, 5200), q: 3, attack: 0.001, decay: between(0.012, 0.03), gain: between(0.05, 0.11) * g });
    return;
  }
  // The burst. Its skin gives: a deep wet slap, the weight of the water under it.
  c.tone(out, t, { f0: 150 * wobble(0.06), f1: 52, glide: 0.11, attack: 0.002, decay: 0.2, gain: 0.5 * g });
  c.burst(out, t, { type: "lowpass", freq: 1100, freq1: 300, q: 0.7, attack: 0.002, decay: 0.16, gain: 0.7 * g, brown: true });
  c.burst(out, t, { freq: 1900 * wobble(0.1), q: 0.9, attack: 0.001, decay: 0.05, gain: 0.34 * g });
  // The column thrown up and its spray: a wash that swells as it rises and falls away as it comes down.
  c.burst(out, t + 0.02, { freq: 2600, freq1: 1100, q: 0.6, attack: 0.07, decay: 0.75, gain: 0.3 * g });
  c.burst(out, t + 0.03, { type: "highpass", freq: 4800, freq1: 3000, q: 0.6, attack: 0.1, decay: 0.9, gain: 0.16 * g });
  c.burst(out, t + 0.05, { type: "lowpass", freq: 520, freq1: 200, q: 0.5, attack: 0.08, decay: 0.7, gain: 0.2 * g, brown: true });
  // Its drops coming back down: thick at first, thinning out.
  for (let i = 0; i < 16; i++) plip(c, out, t + 0.25 + Math.pow(Math.random(), 0.7) * 1.0, g * between(0.6, 1.2));
};

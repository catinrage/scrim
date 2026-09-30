/**
 * Phase 6's equipment and P7d's statuses, heard (all synthesized, as every
 * sound in the game): what an item's look says it sounds like in use
 * (`SoundLook.use`, `wear`) and what a status sounds like on a body
 * (`StatusLook.sound`, driven by audio/status-sounds.ts):
 *
 * - `equip` by variant — "bandage": the dressing's paper torn open, then the
 *   gauze wound round the arm, a soft swish a turn for `amount` s;
 *   "bandage-done": the tail torn off and tucked; "medkit": the case's zip
 *   pulled round, the lid's latch; "medkit-done": its clasp snapped shut;
 *   "crate": an ammo can's latch thrown and its lid, the belts shifting as it
 *   goes down; "crate-down": the can set on the floor; "crate-take": rounds
 *   pulled from it, a rattle of links; "mask-on": the rubber stretched over the
 *   face, the straps' snap, the first breath through the filter; "mask-off":
 *   the seal peeled off; "goggles-on": the tube's power whine rising, a
 *   click; "goggles-off": the whine falling; "thermal-on": a click, the
 *   sensor's hum rising, the calibration shutter's double clack;
 *   "thermal-off": the hum falling.
 * - `breath` — through a gas mask's filter (the local player's, in the head):
 *   "in" a hollow draw, "out" the valve's flutter.
 * - `crackle` — fire on a body: pops and fizz.
 * - `cough` — a gassed soldier's racking cough.
 * - `heartbeat` — the local player's, thudding when a wound bleeds it low.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** A cloth swish: noise swept through a band, soft at both ends. */
const swish = (c: Parameters<Recipe>[0], out: AudioNode, t: number, f0: number, f1: number, dur: number, gain: number): void =>
  c.burst(out, t, { freq: f0, freq1: f1, q: 1.4, attack: dur * 0.45, decay: dur * 0.55, gain });

/** A tear: a rough run of tiny bursts, pitched up as it goes (paper, gauze). */
function tear(c: Parameters<Recipe>[0], out: AudioNode, t: number, dur: number, gain: number, bright = 1): void {
  const n = Math.round(dur / 0.012);
  for (let i = 0; i < n; i++) {
    const at = t + (i * dur) / n + between(0, 0.004);
    c.burst(out, at, { freq: between(1800, 3600) * bright * (1 + i / n), q: 2.2, attack: 0.001, decay: between(0.006, 0.016), gain: between(0.04, 0.1) * gain });
  }
  c.burst(out, t, { type: "highpass", freq: 2500 * bright, q: 0.6, attack: 0.01, decay: dur, gain: 0.05 * gain });
}

/** A zip: its teeth, quick clicks rising in pitch as the slider runs. */
function zip(c: Parameters<Recipe>[0], out: AudioNode, t: number, dur: number, gain: number): void {
  const n = Math.round(dur / 0.009);
  for (let i = 0; i < n; i++) c.click(out, t + (i * dur) / n, 2200 + (2600 * i) / n + between(-150, 150), between(0.05, 0.09) * gain, 0.005, 6);
  swish(c, out, t, 1400, 3200, dur, 0.05 * gain);
}

/** Loose rounds and links rattling in a can. */
function rattle(c: Parameters<Recipe>[0], out: AudioNode, t: number, dur: number, gain: number): void {
  const n = Math.round(dur / 0.022);
  for (let i = 0; i < n; i++) {
    const at = t + between(0, dur);
    c.click(out, at, between(3000, 5200), between(0.05, 0.12) * gain, 0.01, 5);
    if (i % 3 === 0) c.ring(out, at, between(2400, 3400), [1, 2.4], 0.06, 0.025 * gain);
  }
}

/** An ammo can's latch thrown: a steel clack and its lid's spring. */
function latch(c: Parameters<Recipe>[0], out: AudioNode, t: number, gain: number): void {
  c.click(out, t, 2400 * wobble(0.04), 0.3 * gain, 0.012, 4);
  c.tone(out, t, { f0: 540, f1: 380, decay: 0.05, gain: 0.12 * gain });
  c.ring(out, t + 0.004, 1300, [1, 2.1, 3.3], 0.18, 0.05 * gain);
}

export const equip: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "bandage": {
      // The dressing's paper torn open, then the gauze wound round, a turn at a time.
      tear(c, out, t, 0.28, g, 1.2);
      const span = Math.max(0.6, Math.min(cue.amount || 2, 4));
      const turns = Math.max(2, Math.round(span / 0.55));
      for (let i = 0; i < turns; i++) swish(c, out, t + 0.35 + (i * (span - 0.45)) / turns, between(700, 900), between(1600, 2000), 0.32, 0.07 * g);
      return;
    }
    case "bandage-done":
      tear(c, out, t, 0.14, g * 0.8, 0.9);
      swish(c, out, t + 0.15, 900, 600, 0.18, 0.05 * g);
      return;
    case "medkit": {
      // The zip pulled round the case, the lid lifted, the dressings' packets crinkling.
      zip(c, out, t + 0.05, 0.55, g);
      c.click(out, t + 0.66, 1800, 0.14 * g, 0.02, 3);
      const span = Math.max(1, Math.min(cue.amount || 4, 5));
      for (let i = 0; i < 4; i++) tear(c, out, t + 0.9 + (i * (span - 1.1)) / 4, 0.08, 0.6 * g, 1.6);
      return;
    }
    case "medkit-done":
      c.click(out, t, 3400 * wobble(0.03), 0.28 * g, 0.01, 5);
      c.click(out, t + 0.05, 2600, 0.18 * g, 0.008, 4);
      zip(c, out, t + 0.1, 0.25, 0.6 * g);
      return;
    case "crate":
      latch(c, out, t + 0.1, g);
      rattle(c, out, t + 0.25, Math.max(0.3, Math.min(cue.amount || 1, 1.5)) * 0.8, 0.8 * g);
      return;
    case "crate-down":
      // Set on the floor: a hollow steel thunk, the belts settling.
      c.tone(out, t, { f0: 150 * wobble(0.05), f1: 90, decay: 0.12, gain: 0.3 * g });
      c.burst(out, t, { type: "lowpass", freq: 700, q: 0.8, attack: 0.002, decay: 0.09, gain: 0.3 * g });
      c.ring(out, t + 0.003, 480, [1, 2.2, 3.6], 0.3, 0.07 * g);
      rattle(c, out, t + 0.04, 0.3, 0.6 * g);
      return;
    case "crate-take":
      rattle(c, out, t, 0.45, g);
      c.click(out, t + 0.5, 2200, 0.2 * g, 0.015, 4);
      return;
    case "mask-on": {
      // The rubber stretched over the face (a squeak), the straps' snap, the first breath through the filter.
      c.tone(out, t, { type: "triangle", f0: 900 * wobble(0.05), f1: 1400, glide: 0.18, attack: 0.03, decay: 0.2, gain: 0.05 * g });
      swish(c, out, t, 500, 1100, 0.3, 0.11 * g);
      c.click(out, t + 0.32, 1500, 0.35 * g, 0.02, 3);
      c.click(out, t + 0.38, 1300, 0.25 * g, 0.02, 3);
      breathe(c, out, t + 0.5, "in", 1.6 * g);
      return;
    }
    case "mask-off":
      c.tone(out, t, { type: "triangle", f0: 1300 * wobble(0.05), f1: 800, glide: 0.15, attack: 0.02, decay: 0.16, gain: 0.03 * g });
      swish(c, out, t + 0.05, 1200, 500, 0.3, 0.07 * g);
      c.burst(out, t + 0.12, { type: "lowpass", freq: 900, q: 0.7, attack: 0.03, decay: 0.3, gain: 0.05 * g });
      return;
    case "goggles-on":
      // The image tube powering up: a thin whine rising out of hearing's top, a relay's click.
      c.click(out, t, 4200, 0.18 * g, 0.006, 6);
      c.tone(out, t + 0.01, { f0: 2400, f1: 9200, glide: 0.5, attack: 0.08, decay: 0.55, gain: 0.035 * g });
      c.tone(out, t + 0.01, { type: "triangle", f0: 1200, f1: 4600, glide: 0.5, attack: 0.08, decay: 0.45, gain: 0.012 * g });
      return;
    case "goggles-off":
      c.click(out, t, 3600, 0.16 * g, 0.006, 6);
      c.tone(out, t + 0.01, { f0: 8000, f1: 1800, glide: 0.35, attack: 0.005, decay: 0.35, gain: 0.025 * g });
      return;
    case "thermal-on":
      // The sensor's core powering up: a relay's click, a low electronic hum rising, then the calibration shutter's
      // double clack as the picture comes (its flag dropping over the sensor and back).
      c.click(out, t, 3800, 0.16 * g, 0.006, 6);
      c.tone(out, t + 0.01, { type: "triangle", f0: 420, f1: 1650, glide: 0.35, attack: 0.05, decay: 0.45, gain: 0.03 * g });
      c.tone(out, t + 0.02, { f0: 3100, f1: 5400, glide: 0.3, attack: 0.06, decay: 0.3, gain: 0.012 * g });
      c.click(out, t + 0.36, 2300 * wobble(0.03), 0.22 * g, 0.012, 4);
      c.click(out, t + 0.43, 1900 * wobble(0.03), 0.18 * g, 0.012, 4);
      return;
    case "thermal-off":
      c.click(out, t, 3200, 0.15 * g, 0.006, 6);
      c.tone(out, t + 0.01, { type: "triangle", f0: 1500, f1: 380, glide: 0.3, attack: 0.005, decay: 0.3, gain: 0.022 * g });
      return;
  }
};

/** A breath through a mask's filter: a hollow draw in, the exhale valve fluttering out. */
function breathe(c: Parameters<Recipe>[0], out: AudioNode, t: number, way: string, gain: number): void {
  if (way === "in") {
    c.burst(out, t, { freq: 520, freq1: 760, q: 3.5, attack: 0.5, decay: 0.75, gain: 0.07 * gain });
    c.burst(out, t, { type: "lowpass", freq: 1400, q: 0.6, attack: 0.45, decay: 0.8, gain: 0.035 * gain });
    return;
  }
  c.burst(out, t, { freq: 900, freq1: 420, q: 2.5, attack: 0.12, decay: 0.95, gain: 0.06 * gain });
  for (let i = 0; i < 7; i++) c.click(out, t + 0.1 + i * 0.07 + between(0, 0.02), between(380, 520), 0.035 * gain, 0.03, 2);
}

export const breath: Recipe = (c, out, t, cue) => breathe(c, out, t, cue.variant, cue.gain * 1.8);

/** Fire on a body: sharp pops and a fizzing hiss. */
export const crackle: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const pops = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < pops; i++) {
    const at = t + between(0, 0.22);
    c.burst(out, at, { type: "highpass", freq: between(1800, 4200), q: 0.7, attack: 0.0005, decay: between(0.004, 0.012), gain: between(0.12, 0.3) * g });
  }
  c.burst(out, t, { freq: between(900, 1400), q: 0.7, attack: 0.06, decay: 0.22, gain: 0.05 * g });
  c.burst(out, t, { type: "lowpass", freq: 300, q: 0.5, attack: 0.05, decay: 0.2, gain: 0.08 * g, brown: true });
};

/** A racking cough: two or three hard bursts of breath, a rasp in them. */
export const cough: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const n = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < n; i++) {
    const at = t + i * between(0.17, 0.24);
    const w = wobble(0.08);
    c.burst(out, at, { freq: 620 * w, freq1: 380, q: 1.8, attack: 0.008, decay: 0.13, gain: 0.3 * g });
    c.burst(out, at, { type: "lowpass", freq: 900 * w, q: 0.7, attack: 0.005, decay: 0.09, gain: 0.25 * g });
    c.tone(out, at, { type: "sawtooth", f0: 140 * w, f1: 110, decay: 0.08, gain: 0.03 * g });
  }
};

/** The local player's heart, loud in the head: lub, then dub. */
export const heartbeat: Recipe = (c, out, t, cue) => {
  // Felt more than heard: under the fight, never over it.
  const g = cue.gain * 0.35;
  c.tone(out, t, { f0: 62, f1: 44, attack: 0.012, decay: 0.12, gain: 0.5 * g });
  c.burst(out, t, { type: "lowpass", freq: 140, q: 0.7, attack: 0.01, decay: 0.08, gain: 0.25 * g, brown: true });
  c.tone(out, t + 0.2, { f0: 56, f1: 40, attack: 0.012, decay: 0.1, gain: 0.34 * g });
};

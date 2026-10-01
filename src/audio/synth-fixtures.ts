/**
 * The sounds of a building's fixtures and of the noise maker (Heist's world pieces), as their looks say
 * (client/looks/fixtures/looks.ts, client/looks/noise/looks.ts):
 *
 * - **door** — by what it does (`variant`: the `door` event's `what`) and what it is made of (`surface`: wood, or
 *   metal for a steel door); `amount` 1 when whoever did it was running: thrown open, slammed.
 * - **switch** — a light switch's click, or a fuse box's breaker (`variant`); `amount` 1 the lamps came on, 0 off.
 * - **rattle** — the noise maker's clacker running down where it lies.
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** A latch's tongue: two small clicks a moment apart. */
function latch(c: AudioCore, out: AudioNode, t: number, g: number, pitch: number): void {
  c.click(out, t, 2700 * pitch, 0.3 * g, 0.008, 4);
  c.click(out, t + 0.022, 1750 * pitch, 0.22 * g, 0.012, 3);
}

/** A hinge's creak over `span` s: a narrow band of noise sliding up, and a thin tone under it. */
function creak(c: AudioCore, out: AudioNode, t: number, g: number, span: number, steel: boolean): void {
  const f = steel ? between(620, 760) : between(340, 430);
  c.burst(out, t, { freq: f, freq1: f * between(1.25, 1.5), q: 9, attack: span * 0.3, decay: span * 0.7, gain: 0.05 * g });
  c.tone(out, t + span * 0.1, { type: "triangle", f0: f * 0.5, f1: f * 0.62, glide: span * 0.8, attack: span * 0.25, decay: span * 0.6, gain: 0.018 * g });
}

/** The leaf striking home, or its frame: a thud for timber, a clang that rings for steel; `hard` 0..1. */
function strike(c: AudioCore, out: AudioNode, t: number, g: number, steel: boolean, hard: number): void {
  const k = 0.45 + 0.55 * hard;
  if (steel) {
    c.tone(out, t, { f0: 105, f1: 62, decay: 0.1 + 0.08 * hard, gain: 0.5 * k * g });
    c.click(out, t, 1500 * wobble(0.04), 0.5 * k * g, 0.016, 3);
    c.ring(out, t + 0.002, between(430, 500), [1, 2.76, 5.4, 8.9], 0.22 + 0.3 * hard, 0.12 * k * g);
    c.burst(out, t + 0.01, { type: "highpass", freq: 2600, attack: 0.004, decay: 0.07 + 0.1 * hard, gain: 0.07 * k * g });
    return;
  }
  c.burst(out, t, { type: "lowpass", freq: 300 + 160 * hard, q: 0.8, attack: 0.003, decay: 0.07 + 0.06 * hard, gain: 0.75 * k * g });
  c.tone(out, t, { f0: 150, f1: 88, decay: 0.07 + 0.05 * hard, gain: 0.36 * k * g });
  c.ring(out, t + 0.002, between(190, 230), [1, 2.2, 3.6], 0.07 + 0.06 * hard, 0.09 * k * g);
  // Thrown hard, the frame rattles after it.
  if (hard > 0.5) for (let i = 0; i < 3; i++) c.click(out, t + 0.05 + i * between(0.03, 0.05), between(900, 1500), (0.12 * g) / (1 + i), 0.014, 2);
}

/**
 * A door: "open" (its latch, the hinges' creak, the leaf meeting the jamb — a bang when it is thrown open), "close"
 * (the creak as it starts home), "shut" (it strikes its frame and latches — a slam at a run), "unlock" (the bolt
 * drawn), "locked" (the handle rattled against the lock), "blocked" (it bumps what stands in it).
 */
export const door: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const steel = cue.surface === "metal";
  const loud = cue.amount > 0.5 ? 1 : 0;
  const pitch = (steel ? 0.72 : 1) * wobble(0.04);
  switch (cue.variant) {
    case "open":
      latch(c, out, t, g, pitch);
      if (loud) {
        // Thrown open: no creak — a rush of air and the leaf banging on the jamb.
        c.burst(out, t + 0.02, { type: "lowpass", freq: 900, freq1: 300, q: 0.6, attack: 0.03, decay: 0.16, gain: 0.16 * g });
        strike(c, out, t + (steel ? 0.3 : 0.2), g, steel, 0.85);
      } else {
        creak(c, out, t + 0.04, g, steel ? 0.5 : 0.3, steel);
        strike(c, out, t + (steel ? 0.56 : 0.33), g * 0.35, steel, 0);
      }
      return;
    case "close":
      if (!loud) creak(c, out, t + 0.02, g * 0.8, steel ? 0.45 : 0.26, steel);
      else c.burst(out, t, { type: "lowpass", freq: 700, freq1: 260, q: 0.6, attack: 0.04, decay: 0.2, gain: 0.14 * g });
      return;
    case "shut":
      strike(c, out, t, g, steel, loud);
      latch(c, out, t + 0.012, g * (loud ? 1.2 : 0.9), pitch);
      return;
    case "unlock":
      // The bolt drawn: a turn of the cylinder, then the clack of it home.
      c.click(out, t, 3300 * pitch, 0.2 * g, 0.006, 5);
      c.burst(out, t + 0.03, { freq: 1900 * pitch, freq1: 2500 * pitch, q: 3, attack: 0.02, decay: 0.07, gain: 0.05 * g });
      c.click(out, t + 0.12, 1500 * pitch, 0.42 * g, 0.014, 3);
      c.tone(out, t + 0.12, { f0: 520 * pitch, f1: 360 * pitch, decay: 0.04, gain: 0.12 * g });
      if (steel) c.ring(out, t + 0.122, 880, [1, 2.4], 0.1, 0.05 * g);
      return;
    case "locked":
      // The handle worked twice against the lock: it gives a little and stops.
      for (let i = 0; i < 2; i++) {
        const at = t + i * between(0.13, 0.16);
        c.click(out, at, 2100 * pitch, 0.26 * g, 0.01, 3);
        c.tone(out, at + 0.004, { f0: 260 * pitch, f1: 190 * pitch, decay: 0.05, gain: 0.16 * g });
        c.click(out, at + 0.05, 1300 * pitch, 0.16 * g, 0.014, 2);
      }
      return;
    default:
      // Blocked: the leaf bumps what stands in the doorway, softly.
      c.burst(out, t, { type: "lowpass", freq: 260, q: 0.7, attack: 0.004, decay: 0.08, gain: 0.3 * g });
      c.tone(out, t, { f0: 120, f1: 80, decay: 0.06, gain: 0.14 * g });
  }
};

/**
 * A switch thrown: "click" — a light switch's snap, the same either way —; "breaker" — a fuse box's lever: a heavy
 * clack through the cabinet, then the hum of the mains dying away (`amount` 0: the power cut) or rising and settling
 * (1: back on).
 */
export const switchSound: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.03);
  if (cue.variant !== "breaker") {
    c.click(out, t, 3100 * w, 0.5 * g, 0.007, 4);
    c.tone(out, t + 0.001, { f0: 980 * w, f1: 640, decay: 0.025, gain: 0.14 * g });
    c.click(out, t + 0.013, 1900 * w, 0.28 * g, 0.011, 3);
    return;
  }
  const on = cue.amount > 0.5;
  c.click(out, t, 1700 * w, 0.7 * g, 0.016, 3);
  c.tone(out, t, { f0: 170, f1: 85, decay: 0.09, gain: 0.42 * g });
  c.ring(out, t + 0.003, 610 * w, [1, 2.4, 3.9], 0.14, 0.08 * g);
  c.burst(out, t + 0.02, { type: "lowpass", freq: 500, q: 0.7, attack: 0.004, decay: 0.07, gain: 0.2 * g });
  // The mains: its hum running down as the lights die, or coming up and holding as they catch.
  if (on) {
    c.tone(out, t + 0.05, { type: "triangle", f0: 62, f1: 100, glide: 0.25, attack: 0.12, decay: 0.55, gain: 0.07 * g });
    for (let i = 0; i < 3; i++) c.burst(out, t + 0.08 + i * between(0.09, 0.14), { freq: between(2600, 3400), q: 6, attack: 0.004, decay: 0.03, gain: 0.03 * g });
  } else {
    c.tone(out, t + 0.02, { type: "triangle", f0: 100, f1: 38, glide: 0.5, attack: 0.02, decay: 0.6, gain: 0.08 * g });
  }
};

/** How long the clacker runs (s), and how many times its hammer strikes the tin in that time. */
const RATTLE = { time: 1.25, clacks: 22 } as const;

/**
 * The noise maker going off where it lies: its spring lets go and the hammer rattles on the tin's bell — fast at
 * first, slowing as it runs down —, each clack a bright knock and the bell's ring, the tin buzzing on the floor under it.
 */
export const rattle: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const bell = between(1850, 2050);
  // The catch letting go.
  c.click(out, t, 3600, 0.3 * g, 0.006, 5);
  for (let i = 0; i < RATTLE.clacks; i++) {
    // It runs down: the clacks spread out toward the end (the square of its progress), a little unsteady.
    const k = i / (RATTLE.clacks - 1);
    const at = t + 0.03 + RATTLE.time * (0.55 * k + 0.45 * k * k) + between(0, 0.008);
    const level = (0.55 + 0.45 * (1 - k)) * g;
    c.click(out, at, between(2600, 3300), 0.55 * level, 0.008, 4);
    c.ring(out, at + 0.001, bell * wobble(0.015), [1, 2.76, 5.4], 0.09 + 0.1 * k, 0.11 * level);
    if (i % 2 === 0) c.burst(out, at + 0.004, { freq: between(900, 1200), q: 2, attack: 0.002, decay: 0.03, gain: 0.06 * level });
  }
  // The last of the spring: the bell left ringing.
  c.ring(out, t + 0.03 + RATTLE.time + 0.02, bell, [1, 2.76], 0.5, 0.07 * g);
};

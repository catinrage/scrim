/**
 * What the walls-and-ground buildings do, heard (Buildings, batch 3: sim/build/work-gate.ts, work-snare.ts,
 * work-platform.ts, work-pad.ts; the cues: audio/cues-build.ts, audio/build-sounds.ts) — variants of the `build`
 * cue, by what a building says of itself and what it is made of:
 *
 * - **gate-open** — a gate's leaf starts to slide (`amount`: for how long, s): its bolt thrown back, the leaf's
 *   weight rolling along its track, steel dragged on steel, and its stop;
 * - **gate-close** — the leaf starts back (`amount`: for how long, s): its weight let go and rolling home, with no
 *   bolt and no stop — its stop is the clang;
 * - **gate-shut** — it is home: the leaf against its post, the plate ringing on, the latch dropping into its keep;
 * - **plate** — a round on a wall of steel: a heavy clang, lower and longer than sheet metal's ping (`amount`: how
 *   hard);
 * - **snag** — a barb takes hold of whoever pushes through wire: the strand plucked, the cloth giving in two or
 *   three jerks, the coil shaking after it. Never twice the same, and small: it comes a couple of times a second;
 * - **snip** — cutters closing on a strand of it: the bite, the strand parting with a snap and springing away;
 * - **cut** — the last strand parted: the coil let go, springing loose and settling in a rattle;
 * - **rung** — a ladder's rung under hand and boot (`amount`: how far up it, 0..1);
 * - **climbed** — both boots onto a deck, and the deck taking the weight;
 * - **pad-charging** — someone stands on a teleporter's entrance: a relay closing, the coils' hum coming up under
 *   the feet and a whine climbing over it to the jump (`amount`: the count, s). Nothing says the rider stepped off:
 *   it ends by itself when the count would;
 * - **pad-sent** — the jump, where it left: a snap, the charge let go, the air falling in where the body was;
 * - **pad-received** — where it came out: a bright thump, and the plate ringing down;
 * - **pad-jammed** — no room at the far end: the charge sagging away in a buzz, the relay dropping out.
 *
 * A gate's sounds are its tell: its cues are made to carry (their gain, audio/cues-build.ts).
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** How long a gate's slide and a pad's count are voiced (s): the least, the most (the cue's time, less their tails), and with nothing said. */
const SLIDE = { least: 0.15, most: 0.5, usual: 0.35 } as const;
const COUNT = { least: 0.4, most: 1.2, usual: 1 } as const;
/** A sliding leaf's rumble: a beat of it every so often (s), each dying away over this long (s: mostly under the next). */
const ROLL = { every: 0.09, dies: 0.7 } as const;

/** `v` s held within `span` — its usual length when nothing was said (0). */
const within = (v: number, span: { readonly least: number; readonly most: number; readonly usual: number }): number => Math.min(span.most, Math.max(span.least, v || span.usual));

/** A gate's leaf meeting what stops it: steel clangs and rings on, anything else thuds; `hard` 0..1. */
function home(c: AudioCore, out: AudioNode, t: number, g: number, steel: boolean, hard: number): void {
  const k = 0.5 + 0.5 * hard;
  c.tone(out, t, { f0: 100 * wobble(0.05), f1: 55, decay: 0.1 + 0.07 * hard, gain: 0.28 * k * g });
  if (!steel) {
    c.burst(out, t, { type: "lowpass", freq: 320 + 140 * hard, q: 0.8, attack: 0.003, decay: 0.08 + 0.05 * hard, gain: 0.28 * k * g });
    c.ring(out, t + 0.002, between(180, 220), [1, 2.2, 3.6], 0.08 + 0.05 * hard, 0.06 * k * g);
    return;
  }
  c.click(out, t, 1400 * wobble(0.04), 0.24 * k * g, 0.018, 3);
  c.ring(out, t + 0.002, between(340, 400), [1, 2.76, 5.4, 8.9], 0.25 + 0.4 * hard, 0.1 * k * g);
  c.burst(out, t + 0.008, { type: "highpass", freq: 2400, attack: 0.004, decay: 0.06 + 0.08 * hard, gain: 0.05 * k * g });
}

/** A boot coming down on a deck of what it is made of: planks knock hollow, steel rings; `k`: how heavily. */
function boot(c: AudioCore, out: AudioNode, t: number, g: number, steel: boolean, k: number): void {
  if (steel) {
    c.click(out, t, 2300 * wobble(0.06), 0.16 * k * g, 0.01, 3);
    c.tone(out, t, { f0: 140, f1: 85, decay: 0.05, gain: 0.16 * k * g });
    c.ring(out, t + 0.001, between(520, 600), [1, 2.6, 4.1], 0.16, 0.06 * k * g);
    return;
  }
  c.burst(out, t, { type: "lowpass", freq: 430 * wobble(0.08), q: 0.9, attack: 0.002, decay: 0.05, gain: 0.34 * k * g });
  c.tone(out, t, { f0: 150 * wobble(0.06), f1: 92, decay: 0.06, gain: 0.2 * k * g });
  c.ring(out, t + 0.002, between(215, 255), [1, 2.4], 0.1, 0.07 * k * g);
}

/**
 * A gate's leaf rolling along its track for `slide` s: a low rumble kept up beat by beat (one burst only swells and
 * dies away), a roller knocking over a joint on each — and, of steel, steel dragged on steel as it goes, the first
 * half of the way and the second (`down`: the other way, its note falling).
 */
function roll(c: AudioCore, out: AudioNode, t: number, g: number, steel: boolean, slide: number, down: boolean): void {
  const w = wobble(0.04);
  const beats = Math.max(3, Math.round(slide / ROLL.every));
  for (let i = 0; i < beats; i++) {
    const at = t + 0.02 + (i / beats) * slide;
    c.burst(out, at, { type: "lowpass", freq: 260, freq1: 150, q: 0.8, attack: 0.03, decay: ROLL.dies, gain: (i === 0 ? 0.34 : 0.26) * g, brown: true });
    c.click(out, at + between(0.01, 0.03), between(900, 1400), 0.08 * g, 0.012, 3);
  }
  if (!steel) return;
  const [a, b, d, e] = down ? [1000, 780, 1180, 920] : [760, 1000, 940, 1180];
  c.burst(out, t + 0.02, { freq: a * w, freq1: b * w, q: 7, attack: slide * 0.3, decay: slide * 0.7, gain: 0.09 * g });
  c.burst(out, t + 0.02 + slide * 0.45, { freq: d * w, freq1: e * w, q: 7, attack: slide * 0.25, decay: slide * 0.5, gain: 0.08 * g });
}

export const GROUND_SOUNDS: Readonly<Record<string, Recipe>> = {
  "gate-open": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.04);
    const steel = cue.surface === "metal";
    const slide = within(cue.amount, SLIDE);
    // Its bolt thrown back,
    c.click(out, t, (steel ? 1500 : 1100) * w, 0.26 * g, 0.014, 3);
    c.tone(out, t, { f0: 165 * w, f1: 95, decay: 0.05, gain: 0.16 * g });
    // the leaf's weight rolling along its track,
    roll(c, out, t, g, steel, slide, false);
    // and its stop.
    home(c, out, t + slide, g * 0.5, steel, 0.2);
  },
  "gate-close": (c, out, t, cue) => {
    const g = cue.gain;
    const steel = cue.surface === "metal";
    // Its catch let go — a small thing —, and the leaf's weight rolling home: what stops it is the clang.
    c.click(out, t, (steel ? 1900 : 1400) * wobble(0.04), 0.12 * g, 0.01, 4);
    roll(c, out, t, g * 0.85, steel, within(cue.amount, SLIDE), true);
  },
  "gate-shut": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.04);
    const steel = cue.surface === "metal";
    home(c, out, t, g, steel, 1);
    // The latch dropping into its keep.
    c.click(out, t + 0.07, (steel ? 2500 : 1900) * w, 0.2 * g, 0.008, 4);
    c.click(out, t + 0.095, (steel ? 1650 : 1250) * w, 0.16 * g, 0.012, 3);
    c.tone(out, t + 0.095, { f0: 420 * w, f1: 300 * w, decay: 0.04, gain: 0.07 * g });
  },
  plate: (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.06);
    const hard = Math.min(1, Math.max(0, cue.amount));
    c.click(out, t, 1900 * w, 0.26 * g, 0.012, 3);
    c.tone(out, t, { f0: 125 * w, f1: 70, decay: 0.09, gain: 0.22 * g });
    c.ring(out, t + 0.001, between(360, 440), [1, 2.76, 5.4, 8.9], 0.5 + 0.2 * hard, 0.09 * g);
    // What it knocks off the plate's face: paint and scale.
    c.burst(out, t + 0.004, { type: "highpass", freq: 3000, attack: 0.002, decay: 0.05, gain: 0.06 * g });
  },
  snag: (c, out, t, cue) => {
    const g = cue.gain;
    const wire = cue.surface === "metal";
    if (wire) {
      // The strand plucked as the barb takes hold: a thin note bending down,
      const f = between(1500, 2400);
      c.tone(out, t, { type: "triangle", f0: f * 1.06, f1: f * 0.93, glide: 0.07, attack: 0.001, decay: between(0.07, 0.12), gain: 0.065 * g });
      c.ring(out, t + 0.001, f * 2.31, [1, 1.67], 0.06, 0.028 * g);
    }
    // the cloth giving, in two or three jerks,
    const jerks = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < jerks; i++) {
      c.burst(out, t + 0.012 + i * between(0.022, 0.034), { freq: between(900, 1500), freq1: between(2000, 2900), q: 2.2, attack: 0.003, decay: between(0.018, 0.03), gain: (0.19 * g) / (1 + i * 0.4) });
    }
    // and the coil shaking after it (what is not wire only rustles).
    const shakes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < shakes; i++) c.click(out, t + between(0.05, 0.19), wire ? between(2600, 4800) : between(900, 1600), between(0.04, 0.085) * g, between(0.005, 0.01), 5);
  },
  snip: (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.08);
    // The jaws bite,
    c.click(out, t, 2900 * w, 0.2 * g, 0.006, 5);
    c.tone(out, t, { f0: 210 * w, f1: 150, decay: 0.025, gain: 0.06 * g });
    // the strand parts with a snap a moment after,
    const snap = t + between(0.035, 0.06);
    c.click(out, snap, 4300 * w, 0.26 * g, 0.004, 6);
    if (cue.surface !== "metal") return;
    // and springs away: a thin note flying up, the coil shivering after it.
    const f = between(1700, 2600);
    c.tone(out, snap, { type: "triangle", f0: f, f1: f * 1.5, glide: 0.05, attack: 0.001, decay: between(0.06, 0.1), gain: 0.06 * g });
    for (let i = 0; i < 2; i++) c.click(out, snap + between(0.04, 0.14), between(2800, 4800), between(0.03, 0.06) * g, 0.006, 5);
  },
  cut: (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.06);
    const wire = cue.surface === "metal";
    // The last strand parted,
    c.click(out, t, 4200 * w, 0.28 * g, 0.004, 6);
    c.click(out, t + 0.012, 2600 * w, 0.16 * g, 0.008, 4);
    // the coil let go: it springs loose — its note running down as it opens —
    if (wire) {
      const f = between(1300, 1700);
      c.tone(out, t + 0.015, { type: "triangle", f0: f * 1.5, f1: f * 0.6, glide: 0.22, attack: 0.002, decay: 0.24, gain: 0.07 * g });
      c.ring(out, t + 0.02, f * 2.31, [1, 1.67, 2.4], 0.18, 0.03 * g);
    }
    // and settles on the ground in a rattle, each turn of it quieter.
    for (let i = 0; i < 6; i++) {
      const at = t + 0.08 + i * between(0.035, 0.07);
      c.click(out, at, wire ? between(2400, 4600) : between(700, 1300), (0.14 * g) / (1 + i * 0.5), between(0.006, 0.012), 4);
    }
    c.burst(out, t + 0.1, { type: "lowpass", freq: 380, q: 0.8, attack: 0.004, decay: 0.07, gain: 0.14 * g });
  },
  rung: (c, out, t, cue) => {
    const g = cue.gain;
    // Further up the ladder a shorter length of it sounds.
    const p = (1 + 0.14 * Math.min(1, Math.max(0, cue.amount))) * wobble(0.04);
    if (cue.surface === "metal") {
      c.click(out, t, 2200 * p, 0.13 * g, 0.008, 4);
      c.tone(out, t, { f0: 150, f1: 100, decay: 0.03, gain: 0.07 * g });
      c.ring(out, t + 0.001, 760 * p, [1, 2.76], 0.09, 0.04 * g);
      return;
    }
    // A boot on a wooden rung, and the rung taking the weight.
    c.burst(out, t, { type: "lowpass", freq: 520 * p, q: 0.9, attack: 0.002, decay: 0.035, gain: 0.17 * g });
    c.ring(out, t + 0.002, 300 * p, [1, 2.3], 0.05, 0.035 * g);
    c.burst(out, t + 0.015, { freq: 390 * p, freq1: 520 * p, q: 9, attack: 0.04, decay: 0.08, gain: 0.06 * g });
  },
  climbed: (c, out, t, cue) => {
    const g = cue.gain;
    const steel = cue.surface === "metal";
    // Both boots onto the deck, the second a moment after the first,
    boot(c, out, t, g, steel, 1);
    boot(c, out, t + between(0.1, 0.14), g, steel, 0.7);
    // and the deck taking the weight: planks creak, steel only settles.
    const f = steel ? between(600, 720) : between(300, 370);
    c.burst(out, t + 0.04, { freq: f, freq1: f * between(1.25, 1.45), q: 9, attack: 0.08, decay: 0.2, gain: (steel ? 0.03 : 0.05) * g });
    c.tone(out, t + 0.06, { type: "triangle", f0: f * 0.5, f1: f * 0.6, glide: 0.2, attack: 0.07, decay: 0.16, gain: 0.018 * g });
  },
  "pad-charging": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    const count = within(cue.amount, COUNT);
    // A relay closing as the weight comes onto the plate,
    c.click(out, t, 2100 * w, 0.14 * g, 0.008, 4);
    c.click(out, t + 0.03, 1400 * w, 0.09 * g, 0.012, 3);
    // the coils' hum coming up under the feet: there from the first moment, each voice handing over to the next above
    // it as it climbs — never louder early than late —,
    c.tone(out, t, { type: "triangle", f0: 62 * w, f1: 78 * w, glide: count, attack: 0.05, decay: count * 0.9, gain: 0.045 * g });
    c.tone(out, t, { type: "sawtooth", f0: 93 * w, f1: 186 * w, glide: count, attack: count * 0.25, decay: count * 0.5, gain: 0.04 * g });
    c.tone(out, t, { type: "sawtooth", f0: 124 * w, f1: 248 * w, glide: count, attack: count * 0.45, decay: count * 0.45, gain: 0.065 * g });
    c.tone(out, t, { f0: 220 * w, f1: 880 * w, glide: count, attack: count * 0.62, decay: count * 0.33, gain: 0.075 * g });
    c.tone(out, t, { f0: 330 * w, f1: 1320 * w, glide: count, attack: count * 0.8, decay: count * 0.2, gain: 0.07 * g });
    c.tone(out, t, { type: "triangle", f0: 62 * w, f1: 124 * w, glide: count, attack: count * 0.93, decay: 0.08, gain: 0.11 * g });
    // and the whine over it, two a hair apart, climbing all the way to the jump as the air is drawn in over the plate.
    c.tone(out, t, { f0: 440 * w, f1: 1760 * w, glide: count, attack: count * 0.95, decay: 0.06, gain: 0.09 * g });
    c.tone(out, t, { f0: 446 * w, f1: 1800 * w, glide: count, attack: count * 0.95, decay: 0.06, gain: 0.06 * g, detune: 9 });
    c.burst(out, t, { freq: 500 * w, freq1: 3200 * w, q: 1.6, attack: count * 0.94, decay: 0.07, gain: 0.09 * g });
  },
  "pad-sent": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    // The snap,
    c.click(out, t, 4600 * w, 0.38 * g, 0.006, 2);
    c.burst(out, t, { type: "highpass", freq: 2400, q: 0.7, attack: 0.0006, decay: 0.04, gain: 0.32 * g });
    // the charge let go: the whine dropping away at once,
    c.tone(out, t, { f0: 1500 * w, f1: 240 * w, glide: 0.09, attack: 0.002, decay: 0.1, gain: 0.14 * g });
    // and the air falling in where the body was, closing with a soft thump.
    c.burst(out, t + 0.01, { freq: 3000 * w, freq1: 380, q: 1.2, attack: 0.03, decay: 0.16, gain: 0.2 * g });
    c.tone(out, t + 0.05, { f0: 150 * w, f1: 52, glide: 0.1, attack: 0.002, decay: 0.14, gain: 0.3 * g });
  },
  "pad-received": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    // A body's worth of air pushed out at once: a bright thump,
    c.click(out, t, 5000 * w, 0.3 * g, 0.006, 2);
    c.burst(out, t, { type: "highpass", freq: 2800, q: 0.7, attack: 0.0006, decay: 0.04, gain: 0.22 * g });
    c.tone(out, t, { f0: 126 * w, f1: 48, glide: 0.18, attack: 0.002, decay: 0.3, gain: 0.36 * g });
    c.burst(out, t, { type: "lowpass", freq: 1000, freq1: 240, q: 0.7, attack: 0.002, decay: 0.11, gain: 0.26 * g });
    // the plate ringing down — a made thing's clean fifth and octave —, the whine running down with it,
    c.ring(out, t + 0.012, 990 * w, [1, 1.5, 2.01, 3], 0.8, 0.075 * g);
    c.tone(out, t + 0.02, { type: "triangle", f0: 1980 * w, f1: 990 * w, glide: 0.3, attack: 0.004, decay: 0.34, gain: 0.04 * g, detune: 9 });
    // and the air let go.
    c.burst(out, t + 0.03, { freq: 2400 * w, freq1: 600, q: 1, attack: 0.02, decay: 0.26, gain: 0.12 * g });
  },
  "pad-jammed": (c, out, t, cue) => {
    const g = cue.gain;
    const w = wobble(0.03);
    // The charge let down unspent: a buzz sagging away,
    c.tone(out, t, { type: "sawtooth", f0: 310 * w, f1: 92, glide: 0.3, attack: 0.004, decay: 0.32, gain: 0.08 * g });
    c.tone(out, t, { type: "square", f0: 155 * w, f1: 46, glide: 0.3, attack: 0.004, decay: 0.3, gain: 0.045 * g });
    c.burst(out, t, { freq: 1300 * w, freq1: 320, q: 2, attack: 0.006, decay: 0.24, gain: 0.1 * g });
    // and its relay dropping out.
    c.click(out, t + 0.3, 1900 * w, 0.26 * g, 0.01, 3);
    c.click(out, t + 0.345, 1350 * w, 0.2 * g, 0.014, 3);
    c.tone(out, t + 0.345, { f0: 230, f1: 150, decay: 0.04, gain: 0.1 * g });
  },
};

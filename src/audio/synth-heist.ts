/**
 * Heist's small sounds (docs/plan M14; the cues are audio/cues-heist.ts'): a night job is quiet, so these are too —
 * close, dry, mechanical. Each by its cue's `variant`:
 *
 * - **lock** — a lock worked (audio/work-sounds.ts plays them while the hands work): "pick" the pick raked over the
 *   pins, a dry scrape and a tick; "set" a pin setting, a crisp click and a small ring in the plug; "tumbler" a safe's
 *   dial turned and one of its wheels picked up, duller, the door's steel behind it. `amount` is how far the work has
 *   come (0..1): its clicks climb a little as it nears the end.
 * - **safe** — "bolts": the handle thrown and the bolts drawn back, two heavy clunks in a steel box; "door": the door
 *   swung out on its hinges, a slow groan and the stop.
 * - **loot** — "take": a canvas bag heaved up, cloth and what is in it shifting; "drop": it put down, a soft heavy
 *   thud; "jangle": it riding on a running back.
 * - **cuffs** — "ratchet": a bracelet closed, its pawl running over the teeth; "lock": the second one, and the click
 *   of the double lock.
 * - **lamp** — "off": a lamp going dark, its contact's tick and the glass ticking as it cools; "on": its starter
 *   catching, three buzzes each a little longer (client/lamp-power.ts stutters the light the same way).
 * - **power** — "down": a building's power cut, the mains winding down under the fans; "up": it coming back, the
 *   relays pulling in.
 * - **radio** — a guard's handset: "query" one squelch and a low blip (he has noticed something); "alarm" a burst of
 *   garbled speech between two squelches; "clear" a short double blip (nothing there).
 */
import { clamp } from "../core/math";
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** How much a lock's clicks climb over its work (a share of their pitch at the end). */
const TENSION = 0.14;

export const lock: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const pitch = (1 + TENSION * clamp(cue.amount, 0, 1)) * wobble(0.04);
  switch (cue.variant) {
    case "set":
      // A pin sets: the driver snaps over the shear line.
      c.click(out, t, 3100 * pitch, 0.3 * g, 0.007, 5);
      c.tone(out, t + 0.001, { f0: 1050 * pitch, f1: 720 * pitch, decay: 0.022, gain: 0.07 * g });
      c.ring(out, t + 0.002, 3600 * pitch, [1, 1.52], 0.05, 0.03 * g);
      return;
    case "tumbler":
      // The dial turned a little (its spindle's dry purr), then a wheel picked up: a duller click, the door's steel under it.
      c.burst(out, t, { freq: 2100 * pitch, freq1: 2600 * pitch, q: 2.4, attack: 0.03, decay: 0.07, gain: 0.03 * g });
      c.click(out, t + 0.1, 1500 * pitch, 0.32 * g, 0.012, 3);
      c.tone(out, t + 0.1, { f0: 300 * pitch, f1: 210, decay: 0.05, gain: 0.13 * g });
      c.ring(out, t + 0.102, 860 * pitch, [1, 2.3], 0.09, 0.045 * g);
      return;
    default:
      // The pick raked across the pins: a dry scrape and one or two tiny ticks.
      c.burst(out, t, { freq: 5200 * pitch, freq1: 4300 * pitch, q: 5, attack: 0.006, decay: 0.035, gain: 0.1 * g });
      c.click(out, t + between(0.02, 0.05), between(3600, 4600) * pitch, 0.32 * g, 0.005, 6);
      if (Math.random() < 0.4) c.click(out, t + between(0.07, 0.11), between(3900, 5000) * pitch, 0.2 * g, 0.004, 6);
  }
};

/** A heavy bolt striking home in a steel box: the thud, the knock, the box's ring. */
function clunk(c: AudioCore, out: AudioNode, t: number, g: number): void {
  c.tone(out, t, { f0: 122, f1: 58, decay: 0.12, gain: 0.34 * g });
  c.click(out, t, 1100 * wobble(0.05), 0.32 * g, 0.02, 2);
  c.burst(out, t, { type: "lowpass", freq: 420, q: 0.8, attack: 0.003, decay: 0.07, gain: 0.2 * g });
  c.ring(out, t + 0.003, between(380, 440), [1, 2.76, 5.4], 0.3, 0.06 * g);
}

/** How long a safe's door takes to swing out (s): its look's (client/looks/heist/looks.ts SAFE_LOOKS). */
const SWING = 0.9;

export const safe: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "door") {
    // The door's weight on its hinges: a slow groan climbing a little, a thin tone under it, and the stop.
    const f = between(170, 200);
    c.burst(out, t, { freq: f, freq1: f * 1.45, q: 9, attack: SWING * 0.35, decay: SWING * 0.6, gain: 0.07 * g });
    c.tone(out, t + 0.05, { type: "triangle", f0: f * 0.5, f1: f * 0.66, glide: SWING * 0.8, attack: SWING * 0.3, decay: SWING * 0.55, gain: 0.03 * g });
    c.tone(out, t + SWING, { f0: 92, f1: 55, decay: 0.14, gain: 0.26 * g });
    c.burst(out, t + SWING, { type: "lowpass", freq: 260, q: 0.7, attack: 0.004, decay: 0.09, gain: 0.2 * g });
    return;
  }
  // The handle thrown — its spindle's creak — then the bolts drawn back, one after the other.
  c.burst(out, t, { freq: 640, freq1: 900, q: 6, attack: 0.03, decay: 0.09, gain: 0.05 * g });
  c.click(out, t + 0.02, 2300, 0.14 * g, 0.01, 4);
  clunk(c, out, t + 0.13, g);
  clunk(c, out, t + 0.13 + between(0.08, 0.11), 0.8 * g);
};

/** What is in the bag shifting: `n` dull clinks from `t`, spread over `span` s, dying away. */
function clinks(c: AudioCore, out: AudioNode, t: number, n: number, span: number, g: number): void {
  for (let i = 0; i < n; i++) {
    const at = t + (i / n) * span + between(0, span / n);
    const level = g / (1 + i * 0.35);
    c.click(out, at, between(900, 1400), 0.09 * level, 0.012, 2);
    c.ring(out, at + 0.001, between(1400, 2300), [1, 2.1], 0.035, 0.035 * level);
  }
}

export const loot: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "drop":
      // Put down: a soft heavy thud, the canvas settling, what is in it coming to rest.
      c.burst(out, t, { type: "lowpass", freq: 230, q: 0.8, attack: 0.004, decay: 0.12, gain: 0.36 * g });
      c.tone(out, t, { f0: 88, f1: 52, decay: 0.12, gain: 0.22 * g });
      c.burst(out, t + 0.02, { freq: 900, freq1: 500, q: 0.8, attack: 0.02, decay: 0.14, gain: 0.07 * g });
      clinks(c, out, t + 0.03, 3, 0.2, g);
      return;
    case "jangle":
      // On a running back: the canvas slapping, two or three muffled clinks.
      c.burst(out, t, { freq: between(700, 950), q: 0.9, attack: 0.02, decay: 0.09, gain: 0.09 * g });
      clinks(c, out, t + 0.02, 2 + Math.floor(Math.random() * 2), 0.16, 1.5 * g);
      return;
    default:
      // Heaved up: cloth dragged and gathered, the weight shifting inside, the strap's creak as it takes the load.
      c.burst(out, t, { freq: 1300, freq1: 700, q: 0.8, attack: 0.05, decay: 0.2, gain: 0.14 * g });
      c.burst(out, t + 0.06, { type: "lowpass", freq: 320, q: 0.7, attack: 0.03, decay: 0.14, gain: 0.22 * g });
      clinks(c, out, t + 0.08, 5, 0.3, 1.6 * g);
      c.burst(out, t + 0.34, { freq: between(520, 640), freq1: 760, q: 8, attack: 0.04, decay: 0.1, gain: 0.05 * g });
  }
};

/** A bracelet's pawl running over `n` teeth from `t`, slowing as it tightens. */
function ratchet(c: AudioCore, out: AudioNode, t: number, n: number, g: number): number {
  let at = t;
  for (let i = 0; i < n; i++) {
    c.click(out, at, between(3000, 3600), 0.32 * g * (0.7 + (0.3 * i) / n), 0.004, 5);
    if (i % 2 === 0) c.ring(out, at + 0.001, between(2500, 2900), [1, 1.9], 0.03, 0.03 * g);
    at += 0.02 + 0.022 * (i / n) + between(0, 0.005);
  }
  return at;
}

export const cuffs: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "release") {
    // The pawl released and the open bracelet falling against its chain.
    c.click(out, t, 1800, 0.28 * g, 0.012, 3);
    c.ring(out, t + 0.025, 1400 * wobble(0.05), [1, 1.9, 3.1], 0.15, 0.08 * g);
    return;
  }
  if (cue.variant === "lock") {
    // The second bracelet, shorter, then the double lock pressed home and the chain falling slack.
    const end = ratchet(c, out, t, 6, g);
    c.click(out, end + 0.09, 2200, 0.5 * g, 0.012, 4);
    c.tone(out, end + 0.09, { f0: 640, f1: 430, decay: 0.035, gain: 0.15 * g });
    c.ring(out, end + 0.13, between(2000, 2400), [1, 1.9, 3.1], 0.12, 0.05 * g);
    return;
  }
  // The first bracelet swung round a wrist: steel on steel, then the pawl over the teeth.
  c.click(out, t, 1900, 0.3 * g, 0.014, 3);
  c.ring(out, t + 0.002, between(1700, 2100), [1, 2.4], 0.06, 0.06 * g);
  ratchet(c, out, t + 0.07, 9, g);
};

/** How long a lamp's starter stutters before it holds (s) and how many times it catches: client/lamp-power.ts LAMP_ON. */
const STARTER = { time: 0.62, starts: 3 } as const;

export const lamp: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.05);
  if (cue.variant === "on") {
    // The starter: each buzz a little longer and fuller than the last, a plink as each one strikes.
    for (let i = 0; i < STARTER.starts; i++) {
      const at = t + (i / STARTER.starts) * STARTER.time;
      const len = 0.03 + 0.05 * i;
      c.click(out, at, 3000 * w, 0.2 * g, 0.005, 5);
      c.tone(out, at, { type: "sawtooth", f0: 100, attack: 0.002, decay: len, gain: 0.04 * g });
      c.burst(out, at, { freq: 2800, q: 3, attack: 0.002, decay: len, gain: 0.035 * g });
    }
    return;
  }
  // Out: the contact's tick, the mains hum falling away, the glass ticking twice as it cools.
  c.click(out, t, 2600 * w, 0.4 * g, 0.006, 5);
  c.tone(out, t, { type: "triangle", f0: 100, f1: 68, glide: 0.1, attack: 0.003, decay: 0.12, gain: 0.07 * g });
  c.ring(out, t + between(0.05, 0.09), between(4200, 5200), [1, 1.6], 0.1, 0.045 * g);
  c.ring(out, t + between(0.24, 0.4), between(4600, 5600), [1, 1.6], 0.07, 0.028 * g);
};

export const power: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "up") {
    // Back: three relays pulling in, the mains rising and settling, the fans catching.
    for (let i = 0; i < 3; i++) c.click(out, t + i * between(0.09, 0.13), between(1400, 1900), 0.3 * g, 0.014, 3);
    c.tone(out, t + 0.05, { type: "sawtooth", f0: 34, f1: 100, glide: 0.5, attack: 0.25, decay: 0.7, gain: 0.1 * g });
    c.tone(out, t + 0.05, { f0: 60, f1: 200, glide: 0.5, attack: 0.25, decay: 0.6, gain: 0.09 * g });
    c.burst(out, t + 0.1, { freq: 200, freq1: 900, q: 0.8, attack: 0.5, decay: 0.6, gain: 0.08 * g });
    return;
  }
  // Cut: everything that hummed winds down together — the mains an octave and more, the fans coasting to a stop.
  c.tone(out, t, { type: "sawtooth", f0: 100, f1: 24, glide: 1.3, attack: 0.01, decay: 1.5, gain: 0.18 * g });
  c.tone(out, t, { f0: 200, f1: 42, glide: 1.1, attack: 0.01, decay: 1.2, gain: 0.15 * g });
  c.burst(out, t, { freq: 900, freq1: 120, q: 0.8, attack: 0.02, decay: 1.6, gain: 0.16 * g });
  c.burst(out, t + 0.02, { type: "lowpass", freq: 300, freq1: 60, q: 0.6, attack: 0.05, decay: 1.4, gain: 0.3 * g, brown: true });
  c.click(out, t + between(0.4, 0.6), 1600, 0.2 * g, 0.014, 3);
};

/** A handset's squelch: the carrier opening or closing, a rasp of noise. */
function squelch(c: AudioCore, out: AudioNode, t: number, g: number, len = 0.06): void {
  c.burst(out, t, { freq: 1900 * wobble(0.08), q: 0.9, attack: 0.003, decay: len, gain: 0.36 * g });
  c.click(out, t, 2600, 0.2 * g, 0.006, 3);
}

/** A syllable heard through a handset: a band of noise where a vowel's formant would be, short. */
function syllable(c: AudioCore, out: AudioNode, t: number, g: number): number {
  const len = between(0.05, 0.1);
  const f = between(420, 1500);
  c.burst(out, t, { freq: f, freq1: f * between(0.8, 1.25), q: 4, attack: 0.012, decay: len, gain: 0.26 * g });
  c.tone(out, t, { type: "sawtooth", f0: between(110, 150), attack: 0.01, decay: len, gain: 0.03 * g });
  return len + between(0.02, 0.05);
}

export const radio: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "alarm": {
      // The key pressed, a burst of hurried speech, the key let go.
      squelch(c, out, t, g);
      let at = t + 0.08;
      for (let i = 0; i < 5; i++) at += syllable(c, out, at, g);
      squelch(c, out, at + 0.02, 0.8 * g, 0.09);
      return;
    }
    case "clear":
      c.tone(out, t, { type: "square", f0: 780, attack: 0.003, decay: 0.05, gain: 0.045 * g });
      c.tone(out, t + 0.09, { type: "square", f0: 620, attack: 0.003, decay: 0.06, gain: 0.045 * g });
      squelch(c, out, t + 0.18, 0.6 * g, 0.04);
      return;
    default:
      // He has noticed something: the carrier opens, two syllables under his breath, a low blip as it closes.
      squelch(c, out, t, 0.8 * g);
      syllable(c, out, t + 0.09, 0.8 * g);
      syllable(c, out, t + 0.22, 0.7 * g);
      c.tone(out, t + 0.36, { type: "square", f0: 620, attack: 0.003, decay: 0.07, gain: 0.05 * g });
  }
};

/**
 * Light and shadow heard (synthesized, as every sound in the game; their cues: audio/cues-light.ts).
 *
 * `dark` — a darkness, by variant:
 *
 * - "open" — a lantern of black glass breaking and the dark coming out of it (its look's `shatter: "dark"`): the
 *   glass, small and dry; then the air going in after the light — a breath drawn in that swells and is cut short —
 *   over a note that sinks out of hearing, two low tones beating under it as the dome settles;
 * - "sear" — a searing light burning a hole through it: a bright hiss that bites and trails off, spits in it, the
 *   thin ring of the light getting through;
 * - "burnt" — the last of it going up: a rush that rises as it goes, a crackle of embers after it, and the air let
 *   back in — a soft low thump.
 *
 * `sun` — a column of sunlight, by variant (its roar while it stands is a loop: audio/fire-loops.ts):
 *
 * - "call" — it comes down: a bright chord that falls out of the sky — three glassy tones sliding down a fifth as
 *   they swell —, the air torn before it (a hiss sweeping down), and where it lands a deep soft blow and the first
 *   crackle of what it burns;
 * - "gone" — it lets go: the roar drawn up and away, thinning, a last few ticks of the ground cooling.
 *
 * `veil` — a veil over a body, by variant:
 *
 * - "on" — it has settled whole (heard by its wearer alone): the night closing over it — a hush that swells and
 *   sinks, a breath of air falling in pitch, a low note under it going down a third;
 * - "off" — it broke: cloth caught and shaken out — three quick flutters — and the whisper of it letting go, rising.
 *
 * `wisp` — a spirit's orb, by variant:
 *
 * - "release" — it is let go: a breath across a glass's rim — a soft note that blooms and wavers, a fifth over it —
 *   and a few motes of sound falling away from it;
 * - "latch" — it has settled over someone: three glassy notes climbing, quick, the last one held and beating — a
 *   small bell that says "there".
 */
import { between, wobble, type Recipe } from "./synth-kit";

export const dark: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.04);
  switch (cue.variant) {
    case "sear": {
      c.burst(out, t, { type: "highpass", freq: 5600 * w, freq1: 3000, q: 0.7, attack: 0.006, decay: 0.38, gain: 0.32 * g });
      c.burst(out, t + 0.01, { freq: 2300 * w, freq1: 1200, q: 1.2, attack: 0.02, decay: 0.28, gain: 0.16 * g });
      for (let i = 0; i < 4; i++) c.click(out, t + between(0.01, 0.3), between(2600, 6200), between(0.08, 0.17) * g, between(0.008, 0.02), 3);
      c.tone(out, t, { f0: 2960 * w, f1: 3320 * w, glide: 0.2, attack: 0.01, decay: 0.3, gain: 0.03 * g, detune: 9 });
      return;
    }
    case "burnt": {
      // The rush as it goes up, rising; the embers after it; the air let back in.
      c.burst(out, t, { freq: 320 * w, freq1: 2600 * w, q: 1.1, attack: 0.28, decay: 0.5, gain: 0.34 * g });
      c.burst(out, t + 0.05, { type: "highpass", freq: 3400, freq1: 6400, q: 0.6, attack: 0.3, decay: 0.55, gain: 0.14 * g });
      for (let i = 0; i < 12; i++) c.click(out, t + 0.2 + Math.pow(Math.random(), 0.8) * 0.9, between(2200, 6000), between(0.04, 0.1) * g, between(0.008, 0.024), 3);
      c.tone(out, t + 0.3, { f0: 46, f1: 88 * w, glide: 0.12, attack: 0.02, decay: 0.34, gain: 0.3 * g });
      return;
    }
    default: {
      // "open". Its glass: a dry crunch, a few pieces ringing — small, a lantern's, not a bottle's.
      c.burst(out, t, { freq: 3100 * w, q: 0.9, attack: 0.001, decay: 0.05, gain: 0.42 * g });
      c.burst(out, t, { type: "highpass", freq: 5200, q: 0.7, attack: 0.001, decay: 0.09, gain: 0.26 * g });
      for (let i = 0; i < 5; i++) c.ring(out, t + between(0.01, 0.16), between(2400, 5200), [1, 1.48, 2.3], between(0.05, 0.12), between(0.02, 0.045) * g);
      // The air going in after the light: a breath drawn in, swelling, cut short.
      c.burst(out, t + 0.04, { freq: 420 * w, freq1: 1700 * w, q: 1.5, attack: 0.5, decay: 0.07, gain: 0.3 * g });
      c.burst(out, t + 0.04, { type: "lowpass", freq: 260, freq1: 620, q: 0.7, attack: 0.5, decay: 0.09, gain: 0.3 * g, brown: true });
      // The note that sinks out of hearing, and the dome settling: two low tones beating.
      c.tone(out, t + 0.03, { f0: 132 * w, f1: 34, glide: 0.7, attack: 0.04, decay: 1.1, gain: 0.46 * g });
      c.tone(out, t + 0.55, { f0: 55, f1: 49, glide: 1.2, attack: 0.12, decay: 1.25, gain: 0.2 * g });
      c.tone(out, t + 0.55, { f0: 58.2, f1: 51, glide: 1.2, attack: 0.12, decay: 1.25, gain: 0.17 * g });
      c.burst(out, t + 0.58, { type: "lowpass", freq: 180, q: 0.6, attack: 0.02, decay: 0.5, gain: 0.22 * g, brown: true });
    }
  }
};

export const sun: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.03);
  if (cue.variant === "gone") {
    c.burst(out, t, { freq: 1500 * w, freq1: 4200, q: 1.2, attack: 0.03, decay: 0.42, gain: 0.55 * g });
    c.burst(out, t, { type: "lowpass", freq: 300, freq1: 120, q: 0.6, attack: 0.02, decay: 0.3, gain: 0.6 * g, brown: true });
    c.tone(out, t, { f0: 880 * w, f1: 1760 * w, glide: 0.35, attack: 0.02, decay: 0.36, gain: 0.06 * g, detune: 6 });
    for (let i = 0; i < 5; i++) c.click(out, t + 0.25 + Math.pow(Math.random(), 0.7) * 0.8, between(1800, 4200), between(0.06, 0.14) * g, between(0.006, 0.014), 4);
    return;
  }
  // "call". The chord falling out of the sky: a fifth, an octave and a twelfth over its root, sliding down as they swell.
  for (const [ratio, level] of [[1, 0.1], [1.5, 0.075], [2, 0.055], [3, 0.03]] as const) {
    c.tone(out, t, { f0: 1320 * ratio * w, f1: 880 * ratio * w, glide: 0.42, attack: 0.3, decay: 0.5, gain: level * g, detune: 4 * ratio });
  }
  // The air torn before it, sweeping down; then where it lands: a deep soft blow, the ground's first crackle.
  c.burst(out, t, { type: "highpass", freq: 7200, freq1: 1500, q: 0.8, attack: 0.32, decay: 0.22, gain: 0.22 * g });
  c.tone(out, t + 0.34, { f0: 128 * w, f1: 46, glide: 0.2, attack: 0.012, decay: 0.55, gain: 0.5 * g });
  c.burst(out, t + 0.34, { type: "lowpass", freq: 900, freq1: 220, q: 0.7, attack: 0.008, decay: 0.4, gain: 0.5 * g, brown: true });
  c.burst(out, t + 0.35, { freq: 2600 * w, freq1: 1400, q: 0.9, attack: 0.01, decay: 0.5, gain: 0.2 * g });
  for (let i = 0; i < 9; i++) c.click(out, t + 0.4 + Math.pow(Math.random(), 0.8) * 0.9, between(2000, 5600), between(0.04, 0.1) * g, between(0.006, 0.02), 3);
};

export const veil: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.04);
  if (cue.variant === "off") {
    for (let i = 0; i < 3; i++) c.burst(out, t + i * between(0.035, 0.05), { freq: between(700, 1500), q: 1.4, attack: 0.004, decay: between(0.03, 0.05), gain: (0.48 - i * 0.1) * g });
    c.burst(out, t + 0.02, { type: "highpass", freq: 2100 * w, freq1: 6200, q: 0.7, attack: 0.05, decay: 0.26, gain: 0.26 * g });
    c.burst(out, t, { type: "lowpass", freq: 420, freq1: 180, q: 0.6, attack: 0.01, decay: 0.16, gain: 0.32 * g, brown: true });
    return;
  }
  // "on". The hush, the breath of air falling, the low note sinking under it.
  c.burst(out, t, { type: "lowpass", freq: 700, freq1: 240, q: 0.6, attack: 0.3, decay: 0.55, gain: 0.26 * g, brown: true });
  c.burst(out, t + 0.03, { type: "highpass", freq: 5200 * w, freq1: 1700, q: 0.7, attack: 0.22, decay: 0.45, gain: 0.07 * g });
  c.tone(out, t + 0.05, { f0: 196 * w, f1: 155 * w, glide: 0.5, attack: 0.18, decay: 0.55, gain: 0.07 * g });
  c.tone(out, t + 0.05, { f0: 98 * w, f1: 77.5 * w, glide: 0.5, attack: 0.2, decay: 0.6, gain: 0.12 * g });
};

export const wisp: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.02);
  if (cue.variant === "latch") {
    // Three notes climbing — a fourth, then a major third — the last held, a second voice beating against it.
    const notes = [880, 1174.7, 1480] as const;
    notes.forEach((f, i) => c.ring(out, t + i * 0.085, f * w, [1, 2.01, 3.02], i === 2 ? 0.9 : 0.3, (0.1 + i * 0.03) * g));
    c.tone(out, t + 0.17, { f0: 1486 * w, f1: 1474 * w, glide: 0.8, attack: 0.02, decay: 0.85, gain: 0.05 * g });
    c.burst(out, t + 0.16, { type: "highpass", freq: 6200, q: 0.7, attack: 0.01, decay: 0.3, gain: 0.05 * g });
    return;
  }
  // "release". The note that blooms and wavers, its fifth; the breath it is let go on; motes falling away.
  c.tone(out, t, { f0: 587.3 * w, f1: 596 * w, glide: 0.9, attack: 0.22, decay: 0.9, gain: 0.11 * g, detune: 5 });
  c.tone(out, t + 0.04, { f0: 880 * w, f1: 872 * w, glide: 0.9, attack: 0.3, decay: 0.8, gain: 0.06 * g, detune: -6 });
  c.burst(out, t, { freq: 1800 * w, freq1: 3400, q: 1.6, attack: 0.16, decay: 0.4, gain: 0.07 * g });
  for (let i = 0; i < 5; i++) c.tone(out, t + 0.2 + i * between(0.07, 0.13), { f0: between(1700, 3200), attack: 0.004, decay: between(0.08, 0.16), gain: between(0.012, 0.028) * g });
};

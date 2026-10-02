/**
 * A storm called down (the elements; synthesized, as every sound in the game): `thunder` by variant —
 *
 * - "bolt" — a bolt of lightning let go: the air torn open — a hard, bright crack, struck twice a few milliseconds
 *   apart as a real stroke is —, the channel's sizzle dying away, and its thunder close behind: a boom that drops,
 *   and three or four swells of it rolling off;
 * - "strike" — where the bolt lands: a snap, the spit of its sparks, a short buzz of what is left of the current;
 * - "arc" — the current jumping on to another body (`amount`: which jump, 1 the first): a thinner, shorter crack
 *   and its buzz, a little higher each jump;
 * - "zap" — a coil letting go (Buildings): the tear and a long, rough buzz dying off its top, a knock in the cabinet
 *   under it — and no thunder.
 */
import { between, wobble, type Recipe } from "./synth-kit";
import type { AudioCore } from "./engine";

/** The air torn: a broadband snap, its bright edge, and the body of the crack under it. */
function tear(c: AudioCore, out: AudioNode, t: number, g: number, pitch: number): void {
  const w = wobble(0.07) * pitch;
  c.burst(out, t, { type: "highpass", freq: 2900 * w, q: 0.6, attack: 0.0004, decay: 0.035, gain: 0.95 * g });
  c.burst(out, t, { freq: 1500 * w, freq1: 600 * w, q: 0.5, attack: 0.0008, decay: 0.11, gain: 0.7 * g });
  c.click(out, t, 4200 * w, 0.4 * g, 0.004, 1.2);
}

/** What is left of a current: a rough, buzzing fizz that breaks up. */
function buzz(c: AudioCore, out: AudioNode, t: number, dur: number, g: number, pitch: number): void {
  c.tone(out, t, { type: "sawtooth", f0: 118 * pitch, f1: 96 * pitch, glide: dur, attack: 0.004, decay: dur, gain: 0.05 * g });
  c.burst(out, t, { type: "highpass", freq: 5600, freq1: 4200, q: 0.6, attack: 0.004, decay: dur, gain: 0.09 * g });
  const spits = Math.max(2, Math.round(dur * 30));
  for (let i = 0; i < spits; i++) c.burst(out, t + between(0, dur), { freq: between(2200, 5200) * pitch, q: 4, attack: 0.0006, decay: between(0.006, 0.016), gain: between(0.05, 0.12) * g });
}

export const thunder: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "zap": {
      tear(c, out, t, 0.62 * g, 1.4);
      buzz(c, out, t + 0.006, 0.3, 1.05 * g, 1.35);
      c.tone(out, t, { f0: 150, f1: 62, glide: 0.09, attack: 0.002, decay: 0.12, gain: 0.26 * g });
      return;
    }
    case "strike": {
      tear(c, out, t, 0.5 * g, 1.25);
      buzz(c, out, t + 0.01, 0.22, 0.9 * g, 1.2);
      c.tone(out, t, { f0: 210, f1: 80, glide: 0.07, attack: 0.002, decay: 0.09, gain: 0.2 * g });
      return;
    }
    case "arc": {
      const pitch = 1.15 + 0.12 * Math.max(0, cue.amount - 1);
      tear(c, out, t, 0.42 * g, pitch);
      buzz(c, out, t + 0.008, 0.26, 0.8 * g, pitch);
      return;
    }
    default: {
      // The stroke, and its second a few milliseconds on.
      tear(c, out, t, 1.15 * g, 1);
      tear(c, out, t + between(0.022, 0.04), 0.7 * g, 0.86);
      // The channel's sizzle dying away.
      buzz(c, out, t + 0.01, 0.34, g, 1);
      // Its thunder: the boom, dropping, then the swells rolling off — each lower and softer than the last.
      c.tone(out, t + 0.012, { f0: 150, f1: 42, glide: 0.3, attack: 0.004, decay: 0.5, gain: 0.5 * g });
      c.burst(out, t + 0.015, { type: "lowpass", freq: 260, freq1: 60, q: 0.7, attack: 0.012, decay: 1.1, gain: 1.2 * g, brown: true });
      let at = t + 0.2;
      const swells = 3 + (Math.random() < 0.5 ? 1 : 0);
      for (let k = 0; k < swells; k++) {
        const f = between(130, 260) * (1 - k * 0.12);
        c.burst(out, at, { type: "lowpass", freq: f, freq1: f * 0.55, q: 0.6, attack: between(0.06, 0.2), decay: between(0.5, 0.95), gain: between(0.4, 0.62) * g * (1 - k * 0.17), brown: true });
        at += between(0.18, 0.4);
      }
    }
  }
};

/**
 * The freeze grenade heard (Phase 5; synthesized, as every sound in the game): `frost` by variant —
 *
 * - "burst" — the canister bursting (its look's `sound.burst`): a hard crystalline crack — a sharp snap, a glassy
 *   ring of high partials and a scatter of tinkling crystals — and the hiss of the vapour pouring out, a cold rush
 *   that swells and falls away;
 * - "creak" — ice holding a body (the frozen status look's sound, audio/status-sounds.ts): a slow, strained creak
 *   that bends in pitch, a tick or two of the ice settling;
 * - "shatter" — the shell breaking off as it thaws (its ice look's shards): a crack, then glassy pieces tinkling
 *   down and clattering on the floor;
 * - "freeze" (appended: a flask of rime, its look's shatter "ice") — its glass breaking and the ground freezing over:
 *   a run of cracks spreading out through the forming sheet, slowing as it sets.
 */
import { between, wobble, type Recipe } from "./synth-kit";
import type { AudioCore } from "./engine";

/** A glassy crack: a broadband snap and a few bright partials ringing short. */
function crack(c: AudioCore, out: AudioNode, t: number, g: number, pitch: number): void {
  const w = wobble(0.06) * pitch;
  c.burst(out, t, { type: "highpass", freq: 3200 * w, q: 0.7, attack: 0.0004, decay: 0.03, gain: 0.8 * g });
  c.burst(out, t, { freq: 1800 * w, q: 1.3, attack: 0.0006, decay: 0.05, gain: 0.4 * g });
  c.ring(out, t + 0.002, 2900 * w, [1, 1.47, 2.13, 3.05], 0.16, 0.12 * g);
}

/** `n` crystals tinkling over `spread` s: tiny, bright, short rings. */
function tinkle(c: AudioCore, out: AudioNode, t: number, n: number, spread: number, g: number): void {
  for (let i = 0; i < n; i++) {
    const at = t + Math.pow(Math.random(), 1.6) * spread;
    c.ring(out, at, between(4200, 9800), [1, 1.58, 2.41], between(0.03, 0.09), between(0.025, 0.065) * g);
  }
}

export const frost: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "burst": {
      // The canister's crack, glass-hard, a thump of the casing under it.
      crack(c, out, t, 1.1 * g, 1);
      c.tone(out, t, { f0: 180, f1: 90, glide: 0.08, attack: 0.002, decay: 0.09, gain: 0.25 * g });
      tinkle(c, out, t + 0.02, 14, 0.5, g);
      // The vapour pouring out: a cold hiss and a rush under it, swelling then falling away.
      c.burst(out, t + 0.01, { type: "highpass", freq: 4200, freq1: 2400, q: 0.6, attack: 0.05, decay: 1.6, gain: 0.32 * g });
      c.burst(out, t + 0.02, { freq: 7600, q: 1.4, attack: 0.08, decay: 1.1, gain: 0.1 * g });
      c.burst(out, t + 0.03, { type: "lowpass", freq: 900, freq1: 300, q: 0.5, attack: 0.1, decay: 1.2, gain: 0.16 * g, brown: true });
      return;
    }
    case "creak": {
      // A strained creak, bending: a buzz of rough grains through a resonance that slides.
      const f = between(420, 760);
      const dur = between(0.18, 0.4);
      c.tone(out, t, { type: "sawtooth", f0: f, f1: f * between(0.72, 1.3), glide: dur, attack: 0.03, decay: dur, gain: 0.025 * g });
      for (let i = 0; i < 9; i++) c.burst(out, t + (i / 9) * dur, { freq: f * between(2.5, 4), q: 6, attack: 0.002, decay: 0.012, gain: between(0.03, 0.06) * g });
      if (Math.random() < 0.6) c.click(out, t + dur + between(0.02, 0.12), between(3000, 5200), 0.05 * g, 0.006, 5);
      return;
    }
    case "freeze": {
      // A flask of rime breaking: its glass giving way, a breath of cold, then the ground freezing over — cracks
      // running out through the forming sheet, fewer and deeper as it sets, over a low groan of ice taking the strain.
      c.burst(out, t, { type: "highpass", freq: 2400, q: 0.6, attack: 0.0005, decay: 0.045, gain: 0.6 * g });
      c.burst(out, t, { freq: 1500, q: 0.9, attack: 0.001, decay: 0.06, gain: 0.35 * g });
      tinkle(c, out, t + 0.01, 9, 0.35, 0.9 * g);
      c.burst(out, t + 0.02, { type: "highpass", freq: 3800, freq1: 2000, q: 0.6, attack: 0.04, decay: 0.9, gain: 0.2 * g });
      let at = t + 0.08;
      for (let i = 0; i < 11; i++) {
        crack(c, out, at, between(0.28, 0.5) * g * (1 - i / 16), between(0.5, 0.95) - i * 0.02);
        at += between(0.04, 0.09) * (1 + i * 0.22);
      }
      c.tone(out, t + 0.1, { type: "sawtooth", f0: 96, f1: 61, glide: 1.1, attack: 0.25, decay: 1.2, gain: 0.02 * g });
      c.burst(out, t + 0.05, { type: "lowpass", freq: 420, freq1: 180, q: 0.6, attack: 0.2, decay: 1.3, gain: 0.14 * g, brown: true });
      return;
    }
    default: {
      // The shell breaking off: a crack, then the pieces tinkling down and clattering on the floor.
      crack(c, out, t, 0.85 * g, 0.85);
      tinkle(c, out, t + 0.04, 18, 0.7, 1.1 * g);
      for (let i = 0; i < 7; i++) c.burst(out, t + between(0.15, 0.75), { freq: between(1800, 3600), q: 2.5, attack: 0.001, decay: 0.03, gain: between(0.05, 0.11) * g });
      c.burst(out, t, { type: "highpass", freq: 3000, q: 0.6, attack: 0.02, decay: 0.4, gain: 0.08 * g });
    }
  }
};

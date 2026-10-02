/**
 * What is raised, heard (the sim's `raise` action, sim/items/raise.ts; audio/cues-raise.ts), by variant — a raise's
 * sound (its item's look: `nature.raise.sound`) and its moment: `-call` as its channel starts, `-cast` as the body is
 * raised, `-rise` where it stands up (for as long as that takes: `amount`, s), `-deny` on a spot with no body to
 * raise, `-fall` where what it raised falls apart.
 *
 * - **bones**: call — a breath drawn in through hollow reeds, low and rising, a slow rattle under it for as long as
 *   the call takes (`amount`, s); cast — a dry crack, a hollow note struck and dropping a fifth; rise — bones
 *   knocking together one after another, faster and higher as it stands, a creak under them, a last knock as the
 *   head comes up; deny — two dull taps on dead wood; fall — the same bones let go at once: a clatter running down
 *   and scattering, a hollow thud at the end of it.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The longest a call, or a rising, is voiced (s): the cue's time, less its tail. */
const LONGEST = 1.2;

/** One bone knocking on another at `t`: a short dry note of wood, a click on its front. */
function knock(c: Parameters<Recipe>[0], out: AudioNode, t: number, freq: number, gain: number): void {
  c.click(out, t, freq * 3.1, gain * 0.6, 0.004, 4);
  c.tone(out, t, { type: "triangle", f0: freq, f1: freq * 0.86, glide: 0.03, attack: 0.001, decay: between(0.03, 0.06), gain });
}

export const raise: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.04);
  switch (cue.variant) {
    case "bones-call": {
      const dur = Math.min(LONGEST, Math.max(0.3, cue.amount));
      // The breath through the reeds, rising; the note under it; the rattle.
      c.burst(out, t, { freq: 320 * w, freq1: 900 * w, q: 3.2, attack: dur * 0.85, decay: dur * 0.15, gain: 0.1 * g });
      c.tone(out, t, { type: "sine", f0: 73 * w, f1: 98 * w, glide: dur, attack: dur * 0.8, decay: 0.14, gain: 0.12 * g });
      c.tone(out, t + 0.04, { type: "triangle", f0: 146 * w, f1: 185 * w, glide: dur, attack: dur * 0.85, decay: 0.12, gain: 0.04 * g, detune: -8 });
      const n = Math.round(dur / 0.11);
      for (let i = 0; i < n; i++) knock(c, out, t + 0.05 + (i * dur) / n + between(0, 0.02), between(520, 760), between(0.02, 0.05) * g);
      return;
    }
    case "bones-cast":
      c.click(out, t, 2900 * w, 0.3 * g, 0.006, 3);
      c.tone(out, t, { type: "triangle", f0: 294 * w, f1: 196 * w, glide: 0.22, attack: 0.002, decay: 0.34, gain: 0.14 * g });
      c.tone(out, t + 0.01, { f0: 110, f1: 55, glide: 0.2, attack: 0.004, decay: 0.26, gain: 0.2 * g });
      c.burst(out, t + 0.01, { freq: 600 * w, freq1: 240, q: 2.4, attack: 0.02, decay: 0.2, gain: 0.1 * g });
      return;
    case "bones-rise": {
      const dur = Math.min(LONGEST, Math.max(0.3, cue.amount));
      // The knocks crowd toward the end and climb; the creak under them; the head's last knock.
      const n = Math.round(11 * dur);
      for (let i = 0; i < n; i++) {
        const u = i / Math.max(1, n - 1);
        knock(c, out, t + dur * Math.sqrt(u) * 0.92 + between(0, 0.015), (430 + 520 * u) * between(0.9, 1.12), (0.05 + 0.07 * u) * g);
      }
      c.tone(out, t, { type: "sawtooth", f0: 62 * w, f1: 96 * w, glide: dur, attack: dur * 0.5, decay: dur * 0.45, gain: 0.03 * g });
      knock(c, out, t + dur, 1040 * w, 0.14 * g);
      return;
    }
    case "bones-deny":
      knock(c, out, t, 300 * w, 0.12 * g);
      knock(c, out, t + 0.11, 236 * w, 0.11 * g);
      return;
    case "bones-fall": {
      // Let go at once: the clatter running down, a few strays, the thud.
      for (let i = 0; i < 13; i++) {
        const u = i / 12;
        knock(c, out, t + 0.36 * u * u + between(0, 0.02), (980 - 560 * u) * between(0.88, 1.14), (0.13 - 0.06 * u) * g);
      }
      for (let i = 0; i < 4; i++) knock(c, out, t + between(0.4, 0.75), between(380, 620), between(0.03, 0.06) * g);
      c.tone(out, t + 0.3, { f0: 96, f1: 48, glide: 0.12, attack: 0.004, decay: 0.2, gain: 0.24 * g });
      c.burst(out, t + 0.28, { type: "lowpass", freq: 520, q: 0.8, attack: 0.004, decay: 0.16, gain: 0.12 * g });
      return;
    }
  }
};

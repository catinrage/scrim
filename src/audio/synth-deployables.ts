/**
 * The deployables' sounds (ROADMAP Phase 5; cues from audio/cues.ts):
 *
 * - `mine`, by variant — "dig": dirt scraped and patted over the planting's
 *   channel (`amount`: its seconds); "set": the soft thud of it going down;
 *   "arm": the arming click and a short high beep; "click": a tripwire's (or
 *   an AT fuze's) click-clack as it is set off; "hit": a round pinging off its
 *   steel; "detonator": the clacker squeezed twice and its spring; "switch": a
 *   satchel's arming toggle and its chirp; "deny": a placement refused (a low
 *   double beep);
 * - `minePop`: a bounding charge kicked out of the ground — a sharp crack, a
 *   dull thump and the whoosh of it leaping;
 * - `flare`, by variant — "ignite": the striker's scratch and the fizz
 *   flaring up into a roaring hiss; "crackle": a burning flare's sputter (the
 *   director plays them round a burning one: audio/deployables-loops.ts);
 * - `boom`: the extra weight under a big charge's blast (an AT mine, a
 *   satchel) — a sub-bass drop and a long rolling rumble.
 */
import type { Recipe } from "./synth-kit";
import { between } from "./synth-kit";

export const mine: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "dig": {
      // Scrapes of a hand and a blade in dirt, a pat or two, over the channel (at most 1.6 s).
      const span = Math.min(1.6, Math.max(0.4, cue.amount || 1.2));
      const n = 5 + Math.floor(span * 4);
      for (let i = 0; i < n; i++) {
        const at = t + (i / n) * span + between(0, 0.08);
        c.burst(out, at, { type: "bandpass", freq: between(700, 1600), freq1: between(300, 600), q: 0.9, attack: 0.01, decay: between(0.08, 0.16), gain: between(0.05, 0.1) * g });
      }
      c.burst(out, t + span * 0.92, { type: "lowpass", freq: 380, q: 0.7, attack: 0.004, decay: 0.08, gain: 0.18 * g });
      return;
    }
    case "set":
      c.burst(out, t, { type: "lowpass", freq: 420, freq1: 160, q: 0.8, attack: 0.003, decay: 0.12, gain: 0.3 * g });
      c.tone(out, t, { f0: 140, f1: 80, glide: 0.1, attack: 0.002, decay: 0.12, gain: 0.18 * g });
      c.click(out, t + 0.03, 2600, 0.05 * g, 0.01, 3);
      return;
    case "arm":
      c.click(out, t, 3400, 0.16 * g, 0.012, 5);
      c.click(out, t + 0.018, 1800, 0.08 * g, 0.01, 4);
      c.tone(out, t + 0.1, { type: "sine", f0: 2650, attack: 0.004, decay: 0.07, gain: 0.07 * g });
      return;
    case "click":
      c.click(out, t, 2900, 0.22 * g, 0.012, 5);
      c.click(out, t + 0.035, 1500, 0.16 * g, 0.018, 4);
      c.ring(out, t, 1150, [1, 2.2], 0.08, 0.05 * g);
      return;
    case "hit":
      c.click(out, t, 4200, 0.18 * g, 0.008, 3);
      c.ring(out, t, between(1500, 1900), [1, 2.76, 5.4], 0.35, 0.09 * g);
      return;
    case "detonator":
      // The clacker squeezed: a double snap and the spring's buzz.
      c.click(out, t, 2400, 0.34 * g, 0.014, 4);
      c.click(out, t + 0.045, 2100, 0.38 * g, 0.016, 4);
      c.burst(out, t + 0.045, { type: "lowpass", freq: 700, q: 0.8, attack: 0.002, decay: 0.05, gain: 0.12 * g });
      c.tone(out, t + 0.05, { type: "sawtooth", f0: 190, f1: 150, glide: 0.06, attack: 0.002, decay: 0.07, gain: 0.05 * g });
      return;
    case "deny":
      c.tone(out, t, { type: "square", f0: 420, attack: 0.003, decay: 0.06, gain: 0.035 * g });
      c.tone(out, t + 0.09, { type: "square", f0: 330, attack: 0.003, decay: 0.08, gain: 0.035 * g });
      return;
    case "switch":
      c.click(out, t, 3100, 0.26 * g, 0.01, 5);
      c.tone(out, t + 0.06, { type: "square", f0: 1900, attack: 0.003, decay: 0.05, gain: 0.04 * g });
      c.tone(out, t + 0.13, { type: "square", f0: 2500, attack: 0.003, decay: 0.05, gain: 0.04 * g });
      return;
  }
};

export const minePop: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { type: "highpass", freq: 1800, q: 0.7, attack: 0.0005, decay: 0.02, gain: 0.5 * g });
  c.burst(out, t, { type: "lowpass", freq: 900, freq1: 200, q: 0.7, attack: 0.002, decay: 0.16, gain: 0.7 * g });
  c.tone(out, t, { f0: 130, f1: 55, glide: 0.14, attack: 0.002, decay: 0.2, gain: 0.5 * g });
  c.burst(out, t + 0.02, { type: "bandpass", freq: 500, freq1: 2400, q: 1.2, attack: 0.05, decay: 0.25, gain: 0.12 * g });
  // Dirt pattering back down.
  for (let i = 0; i < 6; i++) c.burst(out, t + between(0.15, 0.5), { type: "lowpass", freq: between(600, 1000), q: 0.7, attack: 0.002, decay: 0.03, gain: 0.05 * g });
};

export const flare: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "crackle") {
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) c.click(out, t + between(0, 0.18), between(2500, 7000), between(0.03, 0.08) * g, between(0.004, 0.012), 2);
    c.burst(out, t, { type: "highpass", freq: between(3500, 6000), q: 0.5, attack: 0.02, decay: between(0.08, 0.2), gain: 0.04 * g });
    return;
  }
  // The striker's scratch, then the fizz catching and roaring into a steady hiss.
  c.burst(out, t, { type: "bandpass", freq: 2200, freq1: 1400, q: 1.1, attack: 0.004, decay: 0.07, gain: 0.25 * g });
  c.burst(out, t + 0.06, { type: "highpass", freq: 3000, freq1: 5200, q: 0.5, attack: 0.08, decay: 1.1, gain: 0.22 * g });
  c.burst(out, t + 0.08, { type: "bandpass", freq: 900, q: 0.6, attack: 0.1, decay: 0.9, gain: 0.1 * g, brown: true });
  for (let i = 0; i < 8; i++) c.click(out, t + between(0.1, 0.9), between(3000, 7500), between(0.03, 0.07) * g, between(0.004, 0.01), 2);
};

export const boom: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.tone(out, t, { f0: 48, f1: 20, glide: 0.9, attack: 0.004, decay: 1.7, gain: 1.1 * g });
  c.burst(out, t + 0.03, { type: "lowpass", freq: 260, freq1: 60, q: 0.5, attack: 0.08, decay: 3.4, gain: 0.8 * g, brown: true });
  c.burst(out, t, { type: "lowpass", freq: 1400, freq1: 180, q: 0.6, attack: 0.002, decay: 0.8, gain: 0.7 * g });
};

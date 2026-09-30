/**
 * Fire and gas heard (Phases 4–5; all synthesized, as every sound in the game): the one-shots their looks call for
 * (`SoundLook.pin` "lighter", `shatter`, `vent`) and a flamethrower's burst starting and stopping (its loops are
 * audio/fire-loops.ts):
 *
 * - `ignite` by variant — "lighter": a lighter's wheel scraped over its flint, the click, the rag catching with a
 *   soft whump; "start": a flamethrower's burst catching — a deep whump and a rush of air; "stop": its stream let go
 *   — a sputter and the roar's breath falling away.
 * - `shatter` — a bottle bursting where it lands: a crunch, glass ringing and tinkling as it scatters, and the fuel
 *   catching with a whoomph that swells and rolls.
 * - `vent` — a gas canister venting: the fuze's pop, then a long harsh hiss (`amount` s) with a rush under it,
 *   sputtering now and then, dying down as it empties.
 */
import { between, wobble, type Recipe } from "./synth-kit";

export const ignite: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "lighter": {
      // The wheel over the flint: a rasp of tiny grinds, the click, then the rag catching.
      for (let i = 0; i < 7; i++) c.click(out, t + i * 0.011 + between(0, 0.004), between(3500, 6000), between(0.05, 0.1) * g, 0.004, 5);
      c.click(out, t + 0.085, 2600 * wobble(0.05), 0.2 * g, 0.012, 3);
      c.burst(out, t + 0.1, { type: "lowpass", freq: 260, freq1: 900, q: 0.6, attack: 0.07, decay: 0.35, gain: 0.3 * g, brown: true });
      c.burst(out, t + 0.12, { freq: 1300, q: 0.7, attack: 0.05, decay: 0.3, gain: 0.08 * g });
      return;
    }
    case "start": {
      c.burst(out, t, { type: "lowpass", freq: 180, freq1: 700, q: 0.7, attack: 0.03, decay: 0.45, gain: 0.9 * g, brown: true });
      c.tone(out, t, { f0: 70, f1: 38, glide: 0.3, attack: 0.01, decay: 0.35, gain: 0.35 * g });
      c.burst(out, t + 0.02, { freq: 900, freq1: 1600, q: 0.6, attack: 0.04, decay: 0.3, gain: 0.25 * g });
      return;
    }
    case "stop": {
      for (let i = 0; i < 4; i++) {
        const at = t + between(0.02, 0.28);
        c.burst(out, at, { type: "lowpass", freq: between(300, 600), q: 0.8, attack: 0.004, decay: between(0.04, 0.08), gain: between(0.12, 0.25) * g, brown: true });
      }
      c.burst(out, t, { type: "lowpass", freq: 900, freq1: 200, q: 0.5, attack: 0.01, decay: 0.55, gain: 0.35 * g, brown: true });
      c.burst(out, t, { freq: 1100, freq1: 500, q: 0.6, attack: 0.01, decay: 0.4, gain: 0.08 * g });
      return;
    }
  }
};

export const shatter: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  // The crunch of the bottle giving way.
  c.burst(out, t, { type: "highpass", freq: 2200, q: 0.6, attack: 0.0005, decay: 0.05, gain: 0.7 * g });
  c.burst(out, t, { freq: 1600, q: 0.9, attack: 0.001, decay: 0.07, gain: 0.45 * g });
  // Glass ringing and tinkling as the shards scatter and land.
  const n = 10 + Math.floor(Math.random() * 6);
  for (let i = 0; i < n; i++) {
    const at = t + Math.pow(Math.random(), 1.8) * 0.55;
    const k = between(0.35, 1);
    c.ring(out, at, between(3200, 7800), [1, 1.53, 2.37], between(0.05, 0.16), 0.07 * k * g);
  }
  // The fuel catching: a whoomph that swells, then rolls.
  c.burst(out, t + 0.05, { type: "lowpass", freq: 150, freq1: 820, q: 0.7, attack: 0.12, decay: 0.9, gain: 0.95 * g, brown: true });
  c.tone(out, t + 0.06, { f0: 58, f1: 36, glide: 0.5, attack: 0.05, decay: 0.7, gain: 0.35 * g });
  c.burst(out, t + 0.1, { freq: 700, freq1: 1300, q: 0.5, attack: 0.15, decay: 0.8, gain: 0.18 * g });
};

export const vent: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const time = Math.max(1, Math.min(cue.amount || 5, 8));
  // The fuze's pop.
  c.burst(out, t, { freq: 1000, q: 1, attack: 0.001, decay: 0.035, gain: 0.3 * g });
  c.click(out, t, 3000, 0.2 * g, 0.01, 3);
  // A long harsh hiss, a rush under it: strong at first, dying down as it empties.
  c.burst(out, t + 0.04, { type: "highpass", freq: 2600, q: 0.8, attack: 0.08, decay: time, gain: 0.22 * g });
  c.burst(out, t + 0.04, { freq: 5200, q: 1.5, attack: 0.1, decay: time * 0.8, gain: 0.08 * g });
  c.burst(out, t + 0.05, { type: "lowpass", freq: 700, q: 0.6, attack: 0.2, decay: time * 0.7, gain: 0.1 * g, brown: true });
  // Sputters as it chokes now and then.
  for (let i = 0; i < 6; i++) c.burst(out, t + between(0.3, time * 0.9), { freq: between(2000, 3600), q: 2, attack: 0.008, decay: 0.07, gain: 0.07 * g });
};

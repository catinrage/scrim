/**
 * A baton, heard (its look: client/looks/melee/baton.ts — and what any club's blows land as, the `club` fire style's
 * and a shield bash's `blunt` strike):
 *
 * - **flick** (its draw): the wrist's snap — a short rush of air — and the three sections locking out one after the
 *   other, a hard steel "tchk-tk-tk", the last ringing a little down the shaft;
 * - **swing** (the `melee` cue, its look's `swing`): a thin rod whipping through the air, a rising "fwip" with a faint
 *   whistle off the tip; the heavy blow overhead a longer, deeper rush with the air pushed after it;
 * - **on a body** (`bodyHit`, a blunt strike): a dull, heavy thud with a short slap of cloth over it — no wet blade —,
 *   deeper as it lands harder; on armour that takes the blow (`armour`: a riot suit's plates, a vest's): a hard clack
 *   of polymer and ceramic, the thud muffled under it;
 * - **on a wall or the floor** (`impact`, a blunt strike): by what it strikes — a sharp clack and the steel shaft
 *   ringing off stone or concrete, a bright clang off metal, a hollow knock on wood, a soft thump in sand or earth.
 *
 * No loops: every voice here is a one-shot that stops by itself.
 */
import type { Cue } from "./cue-table";
import { impactSound } from "./surfaces";
import { between, wobble, type Recipe } from "./synth-kit";

type Core = Parameters<Recipe>[0];

/** The flick open: the snap of the wrist, then the sections locking out, the last ringing in the shaft. */
export function batonFlick(c: Core, out: AudioNode, t: number, g: number): void {
  c.burst(out, t, { freq: 1300 * wobble(), freq1: 3400, q: 1.3, attack: 0.012, decay: 0.05, gain: 0.22 * g });
  const lock = [0.045, 0.068, 0.086];
  for (const [i, at] of lock.entries()) {
    const f = (2600 + i * 450) * wobble(0.04);
    c.click(out, t + at, f, (0.32 - i * 0.05) * g, 0.01, 3);
    c.burst(out, t + at, { freq: f * 0.55, q: 3, attack: 0.001, decay: 0.025, gain: 0.16 * g });
  }
  c.ring(out, t + 0.088, 1850 * wobble(0.03), [1, 2.76, 5.4], 0.16, 0.035 * g);
}

/** Its swing: the quick blow's thin whip, or the heavy blow's longer, deeper rush (`stab`). */
export const batonSwing: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "stab") {
    c.burst(out, t, { freq: 340 * wobble(), freq1: 1500, q: 1.4, attack: 0.04, decay: 0.15, gain: 0.5 * g });
    c.burst(out, t + 0.02, { type: "lowpass", freq: 300, q: 0.6, attack: 0.04, decay: 0.16, gain: 0.22 * g, brown: true });
    c.burst(out, t + 0.03, { type: "highpass", freq: 3600, q: 0.8, attack: 0.02, decay: 0.07, gain: 0.06 * g });
    return;
  }
  c.burst(out, t, { freq: 650 * wobble(), freq1: 2300, q: 1.8, attack: 0.025, decay: 0.08, gain: 0.4 * g });
  c.burst(out, t + 0.015, { type: "highpass", freq: 4200 * wobble(), q: 0.9, attack: 0.012, decay: 0.05, gain: 0.08 * g });
};

/** A blunt blow on a body: a thud (deeper the harder it lands), or — on armour that takes it — a hard clack over a muffled thud. */
export function bluntBody(c: Core, out: AudioNode, t: number, cue: Cue): void {
  const g = cue.gain;
  const w = wobble(0.06);
  const k = Math.min(1.3, 0.75 + cue.amount / 120);
  if (cue.variant === "armour") {
    c.burst(out, t, { freq: 1350 * w, q: 2.4, attack: 0.001, decay: 0.035, gain: 0.5 * g });
    c.click(out, t, 3300 * w, 0.32 * g, 0.008, 3);
    c.ring(out, t + 0.001, 820 * w, [1, 2.31, 3.72], 0.07, 0.09 * g);
    c.tone(out, t, { f0: 115 * w, f1: 70, decay: 0.07, gain: 0.24 * g });
    return;
  }
  c.tone(out, t, { f0: 88 * w, f1: 48, decay: 0.1 * k, gain: 0.5 * g * k });
  c.burst(out, t, { type: "lowpass", freq: 320 * w, q: 0.8, attack: 0.001, decay: 0.07 * k, gain: 0.5 * g * k });
  c.burst(out, t, { freq: 1700 * w, q: 1.2, attack: 0.001, decay: 0.03, gain: 0.14 * g });
}

/** A blunt blow on a wall or the floor, by its surface: clack and ring off stone, clang off metal, knock on wood, thump in sand. */
export function bluntImpact(c: Core, out: AudioNode, t: number, cue: Cue): void {
  const g = cue.gain * (cue.variant === "floor" ? 0.8 : 1);
  const w = wobble(0.08);
  switch (impactSound(cue.surface ?? "stone")) {
    case "crack":
      c.burst(out, t, { freq: 1900 * w, q: 2.2, attack: 0.0006, decay: 0.03, gain: 0.48 * g });
      c.click(out, t, 4200 * w, 0.3 * g, 0.006, 3);
      c.tone(out, t, { f0: 170 * w, f1: 100, decay: 0.05, gain: 0.2 * g });
      c.ring(out, t + 0.002, 2050 * w, [1, 2.76, 5.4], 0.2, 0.05 * g);
      for (let i = 0; i < 2; i++) c.click(out, t + between(0.02, 0.08), between(3000, 5000), between(0.03, 0.06) * g, 0.006);
      return;
    case "ping":
      c.click(out, t, 3800 * w, 0.38 * g, 0.008);
      c.ring(out, t, 1250 * w, [1, 1.58, 2.34, 3.1], 0.42, 0.16 * g);
      c.ring(out, t + 0.002, 2050 * w, [1, 2.76], 0.2, 0.04 * g);
      return;
    case "thock":
      c.burst(out, t, { freq: 760 * w, q: 2.2, attack: 0.001, decay: 0.04, gain: 0.45 * g });
      c.ring(out, t, 330 * w, [1, 2.3], 0.1, 0.24 * g);
      return;
    default:
      c.burst(out, t, { type: "lowpass", freq: 520 * w, q: 0.7, attack: 0.002, decay: 0.07, gain: 0.42 * g });
      c.tone(out, t, { f0: 105 * w, f1: 60, decay: 0.06, gain: 0.22 * g });
      c.burst(out, t + 0.006, { type: "highpass", freq: 3400, q: 0.6, attack: 0.008, decay: 0.12, gain: 0.05 * g });
  }
}

/**
 * The sounds of building (Buildings: sim/build/; the cues: audio/cues-build.ts, audio/build-sounds.ts), by `variant`
 * and by what the building is made of (`surface`: metal — a mast, a housing; wood — crates and pallets; cloth — a
 * tent on its poles; sand — bags of it; stone — cast concrete: audio/synth-masonry.ts):
 *
 * - **blow** — a builder's wrench coming down on the work: a ring off steel, a knock on timber, a mallet on a peg
 *   and the cloth's slap, a bag thumped down, a block knocked true;
 * - **staked** — a plan staked out and not begun: a stake pushed in, the tape run out and pulled taut;
 * - **site** — the first of it set down; **built** — the last bolts run home with a ratchet, and a knock to say so
 *   (sand shovelled and the last bag dropped and patted, a trowel's strokes and the last block set);
 *   **repaired** — the same, shorter; **fitted** — a module bolted on; **dismantled** — the ratchet the other way,
 *   and its pieces dropped;
 * - **hit** — a round off it: a ping, a thock, a snap through canvas, a thud in sand, a crack off concrete
 *   (`amount`: how hard, 0..1);
 * - **glass** — a lamp's head shot out: the tube's pop, its glass, the fizz of what was burning in it;
 * - **wreck** — it coming down: a mast and its housings on the ground, crates split, a tent's poles and its cloth
 *   falling in, bags bursting, a wall coming down block on block (`amount`: how much of it was built);
 * - **refused** — a plan that cannot stand there: a dull knock in the builder's own head.
 */
import type { AudioCore } from "./engine";
import { GROUND_SOUNDS } from "./synth-ground";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";
import { MASONRY } from "./synth-masonry";
import { SENTRY_SOUNDS } from "./synth-sentry";
import { INTEL_SOUNDS } from "./synth-intel";

type Made = "metal" | "wood" | "cloth" | "sand" | "stone";
const madeOf = (surface: string | null): Made => (surface === "metal" || surface === "cloth" || surface === "sand" || surface === "stone" ? surface : "wood");

/** One knock on what it is made of; `hard` 0..1. */
function knock(c: AudioCore, out: AudioNode, t: number, g: number, made: Made, hard: number): void {
  if (made === "sand" || made === "stone") return MASONRY[made].knock(c, out, t, g, hard);
  const k = 0.5 + 0.5 * hard;
  if (made === "metal") {
    c.click(out, t, 2300 * wobble(0.06), 0.42 * k * g, 0.01, 4);
    c.tone(out, t, { f0: 150, f1: 90, decay: 0.05, gain: 0.22 * k * g });
    c.ring(out, t + 0.001, between(880, 1080), [1, 2.76, 5.4], 0.16 + 0.12 * hard, 0.085 * k * g);
    return;
  }
  if (made === "wood") {
    c.burst(out, t, { type: "lowpass", freq: 520 * wobble(0.08), q: 0.9, attack: 0.002, decay: 0.05, gain: 0.5 * k * g });
    c.tone(out, t, { f0: 210 * wobble(0.06), f1: 120, decay: 0.05, gain: 0.26 * k * g });
    c.ring(out, t + 0.002, between(250, 310), [1, 2.3], 0.06, 0.06 * k * g);
    return;
  }
  // A mallet on a peg, and the cloth slapping after it.
  c.burst(out, t, { type: "lowpass", freq: 300, q: 0.8, attack: 0.002, decay: 0.06, gain: 0.46 * k * g });
  c.tone(out, t, { f0: 130, f1: 80, decay: 0.05, gain: 0.2 * k * g });
  c.burst(out, t + 0.03, { freq: between(700, 1000), freq1: 420, q: 0.9, attack: 0.012, decay: 0.09, gain: 0.07 * k * g });
}

/** A ratchet's clicks: `n` of them `gap` s apart, rising (tightening) or falling (undoing). */
function ratchet(c: AudioCore, out: AudioNode, t: number, g: number, n: number, gap: number, up: boolean): void {
  for (let i = 0; i < n; i++) {
    const k = up ? 1 + i * 0.05 : 1 - i * 0.04;
    c.click(out, t + i * gap * wobble(0.12), 3000 * k, 0.16 * g, 0.006, 5);
  }
}

/**
 * The tool at work before the knock, on what it is made of: a ratchet on its bolts (`n` clicks `gap` s apart) — or,
 * over the same time, a shovel in sand, a trowel along concrete —, putting it up (`up`) or taking it down.
 */
function tool(c: AudioCore, out: AudioNode, t: number, g: number, made: Made, n: number, gap: number, up: boolean): void {
  if (made === "sand" || made === "stone") MASONRY[made].tool(c, out, t, g, n * gap, up);
  else ratchet(c, out, t, g, n, gap, up);
}

export const build: Recipe = (c, out, t, cue) => {
  // What a sentry says of itself (appended, batch 2: audio/synth-sentry.ts), and what a gate, wire, a ladder and a
  // pad do (batch 3: audio/synth-ground.ts).
  const said = SENTRY_SOUNDS[cue.variant] ?? GROUND_SOUNDS[cue.variant] ?? INTEL_SOUNDS[cue.variant];
  if (said) return said(c, out, t, cue);
  const g = cue.gain;
  const made = madeOf(cue.surface);
  switch (cue.variant) {
    case "blow":
      knock(c, out, t, g, made, 0.7);
      return;
    case "staked": {
      // A plan staked out: a stake pushed into the ground, the tape run out from it and pulled taut, the far stake
      // tapped in. The same whatever is to stand there.
      const w = wobble(0.07);
      c.burst(out, t, { type: "lowpass", freq: 420 * w, q: 0.8, attack: 0.003, decay: 0.045, gain: 0.3 * g });
      c.tone(out, t, { f0: 190 * w, f1: 120, decay: 0.04, gain: 0.14 * g });
      c.burst(out, t + 0.05, { freq: 2400 * w, freq1: 4200 * w, q: 5, attack: 0.09, decay: 0.03, gain: 0.05 * g });
      c.tone(out, t + 0.16, { type: "triangle", f0: 620 * w, f1: 700 * w, glide: 0.03, attack: 0.002, decay: 0.07, gain: 0.05 * g });
      c.click(out, t + 0.2, 1700 * w, 0.2 * g, 0.012, 3);
      c.tone(out, t + 0.2, { f0: 240 * w, f1: 150, decay: 0.035, gain: 0.1 * g });
      return;
    }
    case "site":
      // The first of it set down: two things put on the ground, a strap let go.
      knock(c, out, t, g * 0.7, made, 0.3);
      knock(c, out, t + between(0.11, 0.15), g * 0.55, made, 0.2);
      c.burst(out, t + 0.05, { freq: 1500, freq1: 700, q: 1.2, attack: 0.02, decay: 0.12, gain: 0.04 * g });
      return;
    case "built":
      tool(c, out, t, g, made, 5, 0.045, true);
      knock(c, out, t + 0.3, g, made, 1);
      knock(c, out, t + 0.42, g * 0.6, made, 0.5);
      return;
    case "repaired":
      tool(c, out, t, g, made, 3, 0.045, true);
      knock(c, out, t + 0.2, g * 0.8, made, 0.7);
      return;
    case "fitted":
      // A module bolted on: the ratchet, a firm knock, the catch snapping shut.
      tool(c, out, t, g, made, 4, 0.05, true);
      knock(c, out, t + 0.26, g * 0.8, made, 0.6);
      c.click(out, t + 0.38, 3600, 0.22 * g, 0.008, 6);
      return;
    case "dismantled":
      tool(c, out, t, g, made, 5, 0.04, false);
      for (let i = 0; i < 4; i++) knock(c, out, t + 0.26 + i * between(0.07, 0.11), (g * 0.75) / (1 + i * 0.3), made, 0.4);
      return;
    case "hit": {
      const hard = Math.min(1, Math.max(0, cue.amount));
      if (made === "sand" || made === "stone") {
        MASONRY[made].hit(c, out, t, g, hard);
      } else if (made === "metal") {
        c.click(out, t, 3400 * wobble(0.08), 0.5 * g, 0.006, 5);
        c.ring(out, t + 0.001, between(1300, 1750), [1, 2.4, 4.1], 0.12 + 0.14 * hard, 0.1 * g);
      } else if (made === "wood") {
        c.burst(out, t, { type: "lowpass", freq: 700, q: 0.9, attack: 0.001, decay: 0.04, gain: 0.55 * g });
        c.tone(out, t, { f0: 260, f1: 150, decay: 0.04, gain: 0.2 * g });
        c.click(out, t + 0.004, 1900, 0.16 * g, 0.012, 2);
      } else {
        // Through canvas: a snap, and the cloth's shudder.
        c.burst(out, t, { freq: 2100, freq1: 800, q: 1.4, attack: 0.001, decay: 0.035, gain: 0.3 * g });
        c.burst(out, t + 0.01, { type: "lowpass", freq: 420, q: 0.7, attack: 0.01, decay: 0.09, gain: 0.12 * g });
      }
      return;
    }
    case "glass":
      // The tube's pop, its glass going, the fizz after it.
      c.tone(out, t, { f0: 140, f1: 55, decay: 0.07, gain: 0.5 * g });
      c.burst(out, t, { type: "highpass", freq: 3800, attack: 0.001, decay: 0.16, gain: 0.34 * g });
      for (let i = 0; i < 7; i++) c.click(out, t + 0.02 + i * between(0.02, 0.05), between(4200, 7200), (0.2 * g) / (1 + i * 0.35), 0.01, 6);
      c.burst(out, t + 0.05, { freq: 5200, freq1: 2600, q: 2, attack: 0.03, decay: 0.4, gain: 0.05 * g });
      return;
    case "wreck": {
      const much = 0.5 + 0.5 * Math.min(1, Math.max(0, cue.amount));
      // Sandbags and concrete come down in their own way, with their own weight.
      if (made === "sand" || made === "stone") return MASONRY[made].wreck(c, out, t, g, much);
      // The weight of it coming down.
      c.tone(out, t, { f0: 95, f1: 42, decay: 0.28, gain: 0.6 * much * g });
      c.burst(out, t, { type: "lowpass", freq: 380, freq1: 140, q: 0.7, attack: 0.004, decay: 0.34, gain: 0.5 * much * g });
      if (made === "metal") {
        // The mast on the ground, its housings after it.
        c.ring(out, t + 0.02, between(300, 380), [1, 2.76, 5.4, 8.9], 0.7, 0.16 * much * g);
        for (let i = 0; i < 5; i++) knock(c, out, t + 0.12 + i * between(0.07, 0.13), (g * much) / (1 + i * 0.4), "metal", 0.6);
        return;
      }
      if (made === "wood") {
        // Planks splitting, crates falling apart.
        for (let i = 0; i < 6; i++) {
          const at = t + i * between(0.04, 0.09);
          c.burst(out, at, { freq: between(1400, 2600), q: 2.5, attack: 0.001, decay: 0.03, gain: (0.28 * much * g) / (1 + i * 0.25) });
          knock(c, out, at + 0.015, (g * much * 0.8) / (1 + i * 0.3), "wood", 0.5);
        }
        return;
      }
      // Poles cracking, the cloth falling in on itself.
      for (let i = 0; i < 3; i++) c.burst(out, t + i * between(0.06, 0.12), { freq: between(1200, 1900), q: 3, attack: 0.001, decay: 0.035, gain: 0.26 * much * g });
      c.burst(out, t + 0.06, { type: "lowpass", freq: 900, freq1: 260, q: 0.6, attack: 0.12, decay: 0.6, gain: 0.2 * much * g });
      for (let i = 0; i < 3; i++) c.burst(out, t + 0.2 + i * between(0.12, 0.2), { freq: between(600, 900), freq1: 380, q: 0.9, attack: 0.02, decay: 0.12, gain: (0.1 * much * g) / (1 + i * 0.4) });
      return;
    }
    default:
      // Refused: a dull knock, low.
      c.tone(out, t, { f0: 185, f1: 140, glide: 0.05, attack: 0.002, decay: 0.07, gain: 0.16 * g });
      c.click(out, t, 850, 0.08 * g, 0.012, 2);
  }
};

/**
 * Phase 4's blades and shield, as heard (their looks' `sound`; the engine of
 * a running saw is audio/engine-loops.ts):
 *
 * - a swing (the `melee` cue) by its look's `swing`: the knife's quick bright
 *   slash and its lunge (synth-guns.ts), a machete's heavy sweep and its chop
 *   — and the chop's wind-up, a creak and a rising draw of breath through the
 *   air —, a shield's shove (a whoosh and the plate's whump);
 * - a blow on a riot shield (the `block` cue): a round's dull thunk and the
 *   bright ping over it, a shotgun's pellets as a spatter of them, a blade's
 *   scrape, a fist's thud; and the plate giving way — a crack, a crash, the
 *   pieces tinkling down;
 * - a shield swung between its stances (the `toggle` cue, "shield"): straps
 *   and a flex of the plate, the grip taken.
 */
import { lookOf } from "../client/looks";
import { melee as smallBlade } from "./synth-guns";
import { between, wobble, type Recipe } from "./synth-kit";
import { arc } from "./synth-taser";

/** A swing: its look's whoosh (a small blade's by default). */
export const swing: Recipe = (c, out, t, cue) => {
  const style = lookOf(cue.weapon)?.sound.swing;
  const g = cue.gain;
  if (cue.variant === "windup") {
    // The chop raised: leather creaks, the blade draws a slow breath through the air.
    c.burst(out, t, { freq: 260 * wobble(), freq1: 720, q: 1.2, attack: 0.16, decay: 0.14, gain: 0.16 * g });
    c.click(out, t + 0.03, 1400, 0.05 * g, 0.03, 2);
    return;
  }
  if (style === "machete") {
    const heavy = cue.variant === "stab";
    // A long blade cutting air: a deep sweep, the air pushed after it, a faint hum off the steel.
    c.burst(out, t, { freq: (heavy ? 300 : 460) * wobble(), freq1: heavy ? 1300 : 1900, q: 1.3, attack: heavy ? 0.045 : 0.07, decay: heavy ? 0.16 : 0.22, gain: (heavy ? 0.62 : 0.5) * g });
    c.burst(out, t + 0.02, { type: "lowpass", freq: 320, q: 0.6, attack: 0.05, decay: 0.2, gain: 0.26 * g, brown: true });
    c.ring(out, t + 0.03, 3300 * wobble(0.03), [1, 2.6], 0.24, 0.022 * g);
    if (heavy) c.tone(out, t + 0.06, { f0: 120, f1: 70, decay: 0.12, gain: 0.16 * g });
    return;
  }
  // A taser's drive stun (Phase 4): its arc across the electrodes, touching or not (audio/synth-taser.ts).
  if (style === "arc") {
    arc(c, out, t, cue);
    return;
  }
  if (style === "bash") {
    // A shove with the plate: a short heavy whoosh, then the plastic's whump and a rattle of its straps.
    c.burst(out, t, { type: "lowpass", freq: 900, freq1: 500, q: 0.8, attack: 0.03, decay: 0.12, gain: 0.34 * g });
    c.tone(out, t + 0.07, { f0: 118 * wobble(), f1: 64, decay: 0.13, gain: 0.44 * g });
    c.burst(out, t + 0.07, { freq: 640, q: 1.2, attack: 0.002, decay: 0.07, gain: 0.36 * g });
    c.click(out, t + 0.09, 2100, 0.12 * g);
    c.click(out, t + 0.12, 2900, 0.08 * g);
    return;
  }
  smallBlade(c, out, t, cue);
};

/** A blow on a riot shield, by what struck it (the cue's variant). */
export const block: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.07);
  switch (cue.variant) {
    case "round":
    case "pellet": {
      const k = cue.variant === "pellet" ? 0.45 : 1;
      // The thunk of a round stopped by thick polycarbonate, and the ping ringing off it.
      c.burst(out, t, { freq: 430 * w, q: 1.4, attack: 0.001, decay: 0.05, gain: 0.52 * g * k });
      c.tone(out, t, { f0: 190 * w, f1: 115, decay: 0.07, gain: 0.3 * g * k });
      c.click(out, t, 5200, 0.2 * g * k, 0.006);
      c.ring(out, t + 0.002, 2250 * w, [1, 2.21, 3.63], cue.variant === "pellet" ? 0.12 : 0.3, 0.13 * g * k);
      return;
    }
    case "blade":
      // Steel skidding across the plate.
      c.burst(out, t, { freq: 2500 * w, freq1: 1500, q: 3, attack: 0.004, decay: 0.13, gain: 0.3 * g });
      c.ring(out, t, 1750 * w, [1, 2.4], 0.14, 0.06 * g);
      c.tone(out, t, { f0: 170, f1: 120, decay: 0.05, gain: 0.18 * g });
      return;
    case "break": {
      // It gives: a sharp crack, the crash of the plate breaking up, its pieces tinkling down.
      c.burst(out, t, { type: "highpass", freq: 2200, q: 0.7, attack: 0.0006, decay: 0.05, gain: 0.62 * g });
      c.tone(out, t, { f0: 150, f1: 70, decay: 0.12, gain: 0.34 * g });
      c.burst(out, t + 0.01, { freq: 2800, freq1: 1100, q: 1, attack: 0.004, decay: 0.45, gain: 0.34 * g });
      for (let i = 0; i < 9; i++) c.click(out, t + 0.12 + between(0, 0.55), between(3800, 7200), between(0.05, 0.12) * g, 0.01);
      return;
    }
    default:
      // A fist, a boot, the flat of something: a dull thud on the plate.
      c.tone(out, t, { f0: 140 * w, f1: 80, decay: 0.09, gain: 0.34 * g });
      c.burst(out, t, { freq: 560, q: 1.1, attack: 0.002, decay: 0.06, gain: 0.3 * g });
  }
};

/** A riot shield swung between its stances (the toggle's start): its straps, the plate flexing, the grip taken. */
export function shieldRaise(c: Parameters<Recipe>[0], out: AudioNode, t: number, g: number): void {
  c.burst(out, t, { type: "lowpass", freq: 1400, q: 0.6, attack: 0.05, decay: 0.16, gain: 0.14 * g });
  c.click(out, t + 0.05, 1900, 0.1 * g, 0.02, 2);
  c.burst(out, t + 0.12, { freq: 820 * wobble(), freq1: 600, q: 2.2, attack: 0.01, decay: 0.12, gain: 0.16 * g });
  c.tone(out, t + 0.26, { f0: 210, f1: 160, decay: 0.06, gain: 0.16 * g });
  c.click(out, t + 0.3, 2600, 0.14 * g);
}

/**
 * The launchers' sounds (Phase 5), as each launcher's look says
 * (client/looks SoundLook):
 *
 *  - its launch (`launch`, the sim's `launch` event: the look's `launch`):
 *    the RPG's whoosh-bang — the booster's crack and boom, the backblast's
 *    roar, the motor catching with a rising whoosh that tears away into a
 *    receding hiss —, the M32's thunk — a hollow low punch, a puff of gas and
 *    the cylinder's click as it turns to the next round;
 *  - a rocket passing the listener (`flyby`, audio/flyby.ts): a tearing hiss
 *    that swells as it comes and drops in pitch as it goes by (`amount`: how
 *    close, 0..1);
 *  - its reload (the reload stages, when its look has a `load`): the RPG's
 *    rocket fetched off the back, slid scraping into the tube and seated, the
 *    hammer cocked; the M32's cylinder unlatched and swung open against its
 *    spring, each 40 mm round pushed into a chamber, the cylinder swung shut
 *    and latched.
 */
import type { LoadSoundId } from "../client/looks";
import type { Cue } from "./cues";
import type { AudioCore } from "./engine";
import { between, wobble, type Recipe } from "./synth-kit";

/** A launcher's launch, as its look's `launch` says (the cue's variant). */
export const launch: Recipe = (c, out, t, cue) => {
  if (cue.variant === "rocket") rocketLaunch(c, out, t, cue.gain);
  else if (cue.variant === "thump") thump(c, out, t, cue.gain);
};

/** The RPG: the booster's crack and boom, the backblast's roar, then the motor's whoosh tearing away downrange. */
function rocketLaunch(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const w = wobble(0.04);
  // The booster charge: a sharp crack, a hard boom, a deep punch.
  c.burst(out, t, { type: "highpass", freq: 1800 * w, q: 0.6, attack: 0.0005, decay: 0.025, gain: 1.3 * g });
  c.burst(out, t, { type: "lowpass", freq: 2400 * w, freq1: 260, q: 0.7, attack: 0.001, decay: 0.3, gain: 1.6 * g });
  c.tone(out, t, { f0: 74 * w, f1: 30, glide: 0.35, attack: 0.002, decay: 0.45, gain: 1.1 * g });
  // The backblast's roar: a gust of hot gas and dust.
  c.burst(out, t + 0.004, { type: "lowpass", freq: 900, freq1: 160, q: 0.5, attack: 0.012, decay: 0.9, gain: 0.8 * g, brown: true });
  c.burst(out, t + 0.01, { freq: 520 * w, freq1: 220, q: 0.8, attack: 0.01, decay: 0.35, gain: 0.55 * g });
  // The motor catching: a whoosh rising as it lights, then its hiss tearing away (receding: lower, fainter).
  c.burst(out, t + 0.03, { freq: 700 * w, freq1: 2900, q: 1.3, attack: 0.07, decay: 0.2, gain: 0.7 * g });
  c.burst(out, t + 0.12, { type: "highpass", freq: 3400 * w, freq1: 1200, q: 0.8, attack: 0.03, decay: 1.1, gain: 0.34 * g });
  c.burst(out, t + 0.12, { freq: 1500 * w, freq1: 420, q: 1.1, attack: 0.04, decay: 1.25, gain: 0.3 * g });
  // A rumble rolling back off the yard.
  c.burst(out, t + 0.2, { type: "lowpass", freq: 380, freq1: 110, q: 0.5, attack: 0.15, decay: 1.4, gain: 0.3 * g, brown: true });
}

/** The M32: a hollow thunk, a puff of gas, the cylinder turning to the next round. */
function thump(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const w = wobble(0.05);
  c.tone(out, t, { f0: 128 * w, f1: 52, glide: 0.09, attack: 0.001, decay: 0.16, gain: 1.05 * g });
  c.burst(out, t, { freq: 820 * w, freq1: 260, q: 1.4, attack: 0.001, decay: 0.08, gain: 1.0 * g });
  c.burst(out, t, { type: "highpass", freq: 2400 * w, q: 0.7, attack: 0.0006, decay: 0.012, gain: 0.35 * g });
  // The puff out of the barrel.
  c.burst(out, t + 0.006, { type: "lowpass", freq: 1100, freq1: 220, q: 0.6, attack: 0.01, decay: 0.26, gain: 0.5 * g, brown: true });
  // The cylinder turning: a ratchet's click and its detent.
  c.click(out, t + 0.085, 2900 * w, 0.24 * g, 0.012, 4);
  c.click(out, t + 0.1, 1900 * w, 0.16 * g, 0.01, 3);
  c.ring(out, t + 0.1, 2300 * w, [1, 2.4], 0.07, 0.03 * g);
}

/** A rocket going by: a tearing hiss swelling as it comes, dropping in pitch as it passes (`amount`: how close). */
export const flyby: Recipe = (c, out, t, cue) => {
  const g = cue.gain * (0.35 + 0.65 * Math.max(0, Math.min(1, cue.amount)));
  const w = wobble(0.06);
  c.burst(out, t, { freq: 2600 * w, freq1: 700, q: 1.2, attack: 0.14, decay: 0.45, gain: 0.55 * g });
  c.burst(out, t, { type: "highpass", freq: 4200 * w, freq1: 1600, q: 0.7, attack: 0.12, decay: 0.32, gain: 0.3 * g });
  c.burst(out, t + 0.05, { type: "lowpass", freq: 420, freq1: 140, q: 0.6, attack: 0.1, decay: 0.55, gain: 0.35 * g, brown: true });
  // The motor's crackle in it.
  for (let i = 0; i < 4; i++) c.burst(out, t + between(0.06, 0.24), { type: "highpass", freq: between(2500, 4000), q: 0.8, attack: 0.001, decay: 0.02, gain: 0.08 * g });
};

/** A launcher's reload stage (`cue.variant`), as its look's `load` says. */
export function loadSound(c: AudioCore, out: AudioNode, t: number, cue: Cue, load: LoadSoundId): void {
  if (load === "rocket") rocketLoad(c, out, t, cue);
  else cylinderLoad(c, out, t, cue);
}

/** The RPG: the launcher off the shoulder, a rocket off the back, slid scraping into the tube and seated, the hammer cocked. */
function rocketLoad(c: AudioCore, out: AudioNode, t: number, cue: Cue): void {
  const g = cue.gain;
  switch (cue.variant) {
    case "start":
      c.burst(out, t, { type: "lowpass", freq: 1500, q: 0.5, attack: 0.04, decay: 0.2, gain: 0.1 * g });
      c.click(out, t + 0.12, 1600, 0.1 * g, 0.02, 2);
      return;
    case "magOut":
      // The pack's flap, the rocket drawn out of its canvas.
      c.burst(out, t, { type: "lowpass", freq: 1900, q: 0.6, attack: 0.02, decay: 0.12, gain: 0.12 * g });
      c.burst(out, t + 0.15, { freq: 900, freq1: 1400, q: 0.9, attack: 0.08, decay: 0.25, gain: 0.08 * g });
      c.tone(out, t + 0.4, { f0: 180, f1: 120, decay: 0.08, gain: 0.08 * g });
      return;
    case "magIn":
      // Slid into the tube: a long metal scrape, then the clunk of it seating against the stop.
      c.burst(out, t, { freq: 2200, freq1: 1200, q: 3, attack: 0.05, decay: 0.28, gain: 0.1 * g });
      c.burst(out, t + 0.02, { type: "highpass", freq: 3800, q: 0.8, attack: 0.08, decay: 0.2, gain: 0.04 * g });
      c.click(out, t + 0.32, 1400, 0.4 * g, 0.03, 2);
      c.tone(out, t + 0.32, { f0: 210, f1: 140, decay: 0.09, gain: 0.26 * g });
      c.ring(out, t + 0.33, 1150, [1, 2.2, 3.4], 0.18, 0.04 * g);
      return;
    case "bolt":
      // The hammer thumbed back to full cock.
      c.click(out, t, 2400, 0.28 * g, 0.012, 4);
      c.click(out, t + 0.07, 3200, 0.42 * g, 0.014, 5);
      c.tone(out, t + 0.07, { f0: 640, f1: 470, decay: 0.04, gain: 0.14 * g });
      return;
  }
}

/** The M32: the cylinder unlatched and swung open (its spring's ratchet), a round into each chamber, swung shut and latched. */
function cylinderLoad(c: AudioCore, out: AudioNode, t: number, cue: Cue): void {
  const g = cue.gain;
  switch (cue.variant) {
    case "start":
      c.click(out, t, 2600, 0.3 * g, 0.012, 4);
      // Its spring wound by the turn: a ratchet's run of ticks.
      for (let i = 0; i < 6; i++) c.click(out, t + 0.12 + i * 0.045, 3600 * wobble(0.04), 0.1 * g, 0.006, 5);
      c.burst(out, t + 0.42, { freq: 1300, freq1: 800, q: 2, attack: 0.01, decay: 0.08, gain: 0.14 * g });
      c.tone(out, t + 0.45, { f0: 300, f1: 210, decay: 0.06, gain: 0.14 * g });
      return;
    case "shell":
      // A fat 40 mm round pushed home into its chamber: a hollow thock and the rim's click.
      c.burst(out, t, { freq: 900, freq1: 1400, q: 2.2, attack: 0.02, decay: 0.05, gain: 0.1 * g });
      c.tone(out, t + 0.05, { f0: 260 * wobble(0.03), f1: 170, decay: 0.07, gain: 0.26 * g });
      c.click(out, t + 0.055, 2100, 0.24 * g, 0.014, 3);
      return;
    case "bolt":
      // Swung shut: the frame's heavy clack and the latch.
      c.burst(out, t, { freq: 1100, freq1: 700, q: 1.6, attack: 0.005, decay: 0.07, gain: 0.3 * g });
      c.click(out, t + 0.01, 2500, 0.45 * g, 0.018, 3);
      c.tone(out, t + 0.01, { f0: 380, f1: 260, decay: 0.07, gain: 0.24 * g });
      c.click(out, t + 0.09, 3400, 0.22 * g, 0.01, 5);
      c.ring(out, t + 0.012, 1800, [1, 2.3], 0.12, 0.04 * g);
      return;
  }
}

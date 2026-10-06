/**
 * An en-bloc clip thrown out of a rifle (the `clip` cue; sim/items/clip.ts): an M1 Garand's ping.
 *
 * - **Empty** (its last round fired): the follower's snap, then the ping — spring steel ringing bright and high, two
 *   near partials beating as the clip spins up out of the action, inharmonic overtones dying first, a pitch that
 *   sags a hair as it flies off — and, half a second on, the clip's light tinks where it lands.
 * - **Part-spent** (`variant` "rounds": thrown out by a reload with rounds still in it): the latch's clack, a dull,
 *   short ring (the cartridges damp the steel), and a heavier clatter of clip and brass landing.
 */
import { between, wobble, type Recipe } from "./synth-kit";

/** The ping's pitch (Hz) and how long it rings (s). */
const PING = 2650;
const RING = 0.55;
/** The spring steel's overtones (ratios to the ping): inharmonic, as a struck strip's are. */
const OVERTONES = [2.41, 3.93, 5.62] as const;

export const clip: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.02);
  const f = PING * w;
  const land = t + between(0.42, 0.55);
  if (cue.variant === "rounds") {
    c.click(out, t, 2900 * w, 0.4 * g, 0.012, 3);
    c.tone(out, t, { f0: f * 0.8, attack: 0.001, decay: 0.09, gain: 0.07 * g });
    c.burst(out, t + 0.005, { freq: 1500, freq1: 1100, q: 2.5, attack: 0.004, decay: 0.07, gain: 0.12 * g });
    c.click(out, land, 2200, 0.26 * g, 0.016);
    c.tone(out, land, { f0: 420, f1: 300, decay: 0.05, gain: 0.12 * g });
    for (let i = 0; i < 3; i++) c.ring(out, land + 0.04 + i * between(0.03, 0.06), between(3600, 4600), [1, 2.3], 0.07, 0.025 * g);
    return;
  }
  c.click(out, t, 4200 * w, 0.32 * g, 0.006, 3);
  c.tone(out, t, { f0: f, f1: f * 0.985, glide: RING, attack: 0.001, decay: RING, gain: 0.22 * g });
  c.tone(out, t, { f0: f * 1.011, f1: f * 0.996, glide: RING, attack: 0.001, decay: RING * 0.8, gain: 0.12 * g });
  c.ring(out, t, f, OVERTONES, RING * 0.5, 0.07 * g);
  c.burst(out, t, { type: "highpass", freq: 6000, q: 0.7, attack: 0.0008, decay: 0.03, gain: 0.08 * g });
  // It lands: a light tink on the floor, and a smaller one as it settles.
  c.click(out, land, 3400, 0.14 * g, 0.008);
  c.ring(out, land, 1900 * wobble(0.04), [1, 2.7], 0.12, 0.04 * g);
  c.click(out, land + 0.11, 3000, 0.07 * g, 0.006);
  c.ring(out, land + 0.11, 2100 * wobble(0.04), [1, 2.6], 0.08, 0.02 * g);
};

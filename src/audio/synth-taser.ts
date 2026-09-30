/**
 * The taser's sounds (Phase 4: client/looks/taser/): an X26's pulses are 19 a second, each a spark gap's hard snap —
 * the "clack-clack-clack" of the current. Every sound here is built from that one clack:
 *
 * - `pop` — the cartridge fired (its look's `launch`): the nitrogen charge's sharp crack and a hollow plastic thock,
 *   the doors blown off the bays, then the first clacks as the circuit closes;
 * - `zap` — a stunned body's crackle (its status look's sound, audio/status-sounds.ts): five clacks at the device's
 *   rate, a little ragged, played back to back while it lasts;
 * - `probes` / `drive` — the current going in (the `tase` event): the probes striking home (a small thwack) or the
 *   contacts pressed in, and a dense burst of clacks with the arc's fizz over it; a jolt that did not take (numb, a
 *   shield) only snaps once;
 * - `arc` — a drive stun's arc across the front electrodes as the trigger is pulled (its look's swing sound): a loud
 *   crackling buzz.
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The device's pulses a second (an X26's 19), and how ragged their spacing is (share of a period). */
const RATE = 19;
const RAGGED = 0.12;

/** One pulse: a spark gap's snap — a hard broadband transient, a bright crack, a knock in the plastic. */
function clack(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const w = wobble(0.08);
  c.burst(out, t, { type: "highpass", freq: 3800 * w, q: 0.7, attack: 0.0004, decay: 0.005, gain: 0.34 * g });
  c.click(out, t, 2300 * w, 0.3 * g, 0.006, 1.6);
  c.burst(out, t + 0.0008, { freq: 820 * w, q: 2.2, attack: 0.0006, decay: 0.012, gain: 0.16 * g });
}

/** `n` clacks at the device's rate from `t`, their level `g` (a little uneven). */
function clacks(c: AudioCore, out: AudioNode, t: number, n: number, g: number): void {
  const period = 1 / RATE;
  for (let i = 0; i < n; i++) clack(c, out, t + i * period + between(-RAGGED, RAGGED) * period, g * between(0.8, 1.05));
}

/** The arc's fizz over the clacks: a thin, bright hiss that crackles on and off. */
function fizz(c: AudioCore, out: AudioNode, t: number, dur: number, g: number): void {
  c.burst(out, t, { type: "highpass", freq: 6200, freq1: 5200, q: 0.6, attack: 0.01, decay: dur, gain: 0.06 * g });
  c.burst(out, t, { freq: 1500, q: 3, attack: 0.02, decay: dur * 0.8, gain: 0.035 * g });
}

/** The cartridge fired: the nitrogen's crack, the bay doors' thock, a breath of gas, the first clacks. */
function pop(c: AudioCore, out: AudioNode, t: number, g: number): void {
  const w = wobble(0.04);
  c.burst(out, t, { type: "highpass", freq: 2600 * w, q: 0.8, attack: 0.0005, decay: 0.028, gain: 0.62 * g });
  c.burst(out, t, { freq: 1100 * w, q: 1.6, attack: 0.001, decay: 0.045, gain: 0.34 * g });
  c.tone(out, t, { f0: 240 * w, f1: 110, decay: 0.05, gain: 0.22 * g });
  c.burst(out, t + 0.004, { type: "lowpass", freq: 1800, freq1: 600, q: 0.5, attack: 0.006, decay: 0.12, gain: 0.1 * g });
  clacks(c, out, t + 0.07, 3, 0.55 * g);
}

/** The taser's one-shots, by the cue's variant. */
export const taser: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "pop":
      pop(c, out, t, g);
      return;
    case "zap":
      clacks(c, out, t, 5, 0.62 * g);
      return;
    case "probes":
    case "drive": {
      // It did not take (numb, a shield's plate, dead): one snap.
      if (cue.amount <= 0) {
        clack(c, out, t, 0.7 * g);
        return;
      }
      if (cue.variant === "probes") c.burst(out, t, { freq: 1400, q: 1.4, attack: 0.001, decay: 0.03, gain: 0.2 * g });
      clacks(c, out, t, 7, 0.9 * g);
      fizz(c, out, t, 0.36, g);
      return;
    }
    default:
      arc(c, out, t, cue);
  }
};

/** A drive stun's arc across the electrodes (the trigger pulled): a loud crackling buzz, ten clacks and the fizz. */
export const arc: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  clacks(c, out, t, 10, 0.85 * g);
  fizz(c, out, t, 0.5, 1.3 * g);
  c.tone(out, t, { type: "sawtooth", f0: RATE * 6, decay: 0.5, gain: 0.018 * g });
};

/**
 * Beacon's sounds (audio/cues-beacon.ts says when): the lantern catching and dying where it stands, and the few notes
 * that say how the light is going, heard in the head — never placed, so they say nothing of where anyone is. Short, and
 * under the fight's own sound.
 *
 * By variant —
 * - "ignite" (at the lantern): a striker's tick, the mantle catching with a soft pop and a breath of flame, a glassy
 *   note swelling as it comes up to heat;
 * - "die" (at the lantern): the hiss sagging away, a puff, the glass ticking as it cools;
 * - "move" (in the head): the next spot is told — two clear notes stepping up a fourth over a low bell: go;
 * - "taken": the local side holds the light — a warm rising third and fifth;
 * - "lost": the other side has it now — the same falling, dulled;
 * - "contested": both sides in it — two notes a tritone apart, beating, over a low knock;
 * - "tick": one of the last seconds before the light moves — a dry wooden tick, a little higher as the move nears
 *   (`amount` 0..1).
 */
import type { AudioCore } from "./engine";
import type { Recipe } from "./synth-kit";

/** The stings' own level: under a door's latch, as Heist's are. */
const LEVEL = 0.75;

/** A struck note with a soft octave over it. */
function note(c: AudioCore, out: AudioNode, t: number, f: number, decay: number, gain: number): void {
  c.tone(out, t, { type: "triangle", f0: f, attack: 0.005, decay, gain });
  c.tone(out, t, { f0: f * 2, attack: 0.005, decay: decay * 0.5, gain: gain * 0.22 });
}

export const beacon: Recipe = (c, out, t, cue) => {
  const g = cue.gain * LEVEL;
  switch (cue.variant) {
    case "ignite":
      c.click(out, t, 3200, 0.12 * g, 0.01, 3);
      c.click(out, t + 0.09, 2900, 0.1 * g, 0.01, 3);
      c.burst(out, t + 0.16, { type: "lowpass", freq: 900, freq1: 300, q: 0.8, attack: 0.004, decay: 0.16, gain: 0.22 * g });
      c.burst(out, t + 0.18, { type: "bandpass", freq: 2600, freq1: 1500, q: 0.9, attack: 0.08, decay: 0.7, gain: 0.07 * g });
      c.tone(out, t + 0.2, { f0: 660, f1: 880, glide: 0.6, attack: 0.25, decay: 0.7, gain: 0.025 * g });
      c.tone(out, t + 0.2, { type: "triangle", f0: 110, attack: 0.3, decay: 0.8, gain: 0.05 * g });
      return;
    case "die":
      c.burst(out, t, { type: "bandpass", freq: 2200, freq1: 600, q: 0.8, attack: 0.01, decay: 0.5, gain: 0.08 * g });
      c.burst(out, t + 0.05, { type: "lowpass", freq: 500, freq1: 160, q: 0.7, attack: 0.01, decay: 0.25, gain: 0.14 * g });
      c.tone(out, t, { f0: 880, f1: 420, glide: 0.45, attack: 0.01, decay: 0.45, gain: 0.02 * g });
      c.click(out, t + 0.6, 5200, 0.03 * g, 0.006, 6);
      c.click(out, t + 0.95, 4800, 0.02 * g, 0.006, 6);
      return;
    case "move":
      c.tone(out, t, { f0: 98, attack: 0.004, decay: 1.2, gain: 0.07 * g });
      note(c, out, t, 392, 0.45, 0.06 * g);
      note(c, out, t + 0.16, 523.3, 0.9, 0.065 * g);
      return;
    case "taken":
      note(c, out, t, 349.2, 0.35, 0.06 * g);
      note(c, out, t + 0.09, 440, 0.35, 0.06 * g);
      note(c, out, t + 0.18, 523.3, 0.85, 0.07 * g);
      return;
    case "lost":
      c.tone(out, t, { f0: 70, f1: 48, glide: 0.25, attack: 0.004, decay: 0.3, gain: 0.16 * g });
      note(c, out, t, 440, 0.3, 0.05 * g);
      note(c, out, t + 0.12, 349.2, 0.35, 0.05 * g);
      note(c, out, t + 0.24, 293.7, 0.8, 0.055 * g);
      return;
    case "contested":
      c.burst(out, t, { type: "lowpass", freq: 260, q: 0.7, attack: 0.004, decay: 0.12, gain: 0.12 * g });
      c.tone(out, t, { type: "triangle", f0: 311.1, attack: 0.01, decay: 0.6, gain: 0.05 * g });
      c.tone(out, t, { type: "triangle", f0: 440, attack: 0.01, decay: 0.6, gain: 0.04 * g, detune: 8 });
      return;
    default: {
      // A tick: dry, a little higher the nearer the move.
      const f = 1500 + 900 * Math.min(1, Math.max(0, cue.amount ?? 0));
      c.click(out, t, f, 0.09 * g, 0.012, 5);
      c.tone(out, t, { f0: f / 2, attack: 0.002, decay: 0.05, gain: 0.025 * g });
    }
  }
};

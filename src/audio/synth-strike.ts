/**
 * Strike's bomb, heard (docs/plan M6.4; the cues are audio/cues-strike.ts', the hands' work is audio/work-sounds.ts'):
 *
 * - **beep** — one beep of the fuse: a clean electronic tone, a sine with a hard little edge to it, short and dry.
 *   `amount` is how far the fuse has run (0 as it starts .. 1 at its end): the pitch climbs a fifth over the fuse and
 *   the beep gets a second voice a fourth above it in the last of it — the tempo is the sim's own (the beeps come as
 *   `noise` events, quickening), what quickens here is the pitch, so a distant listener hears it urgent too;
 * - **tape** — the plant's work: a strip of tape pulled off its roll and pressed down, a rasp and a soft tap;
 * - **snip** — the defuse's work: a wire cut, the cutters' small bite and the tick of the jaws meeting.
 */
import { clamp } from "../core/math";
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The beep's pitch at the start of the fuse and at its end (Hz). */
const PITCH = { from: 1760, to: 2637 } as const;

export const bomb: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "tape":
      // Pulled off the roll (a rasp, rising), laid down: a soft pat and a tiny click of the roll's end.
      c.burst(out, t, { freq: 3600, freq1: 5200, q: 1.6, attack: 0.01, decay: 0.12, gain: 0.07 * g });
      c.burst(out, t + 0.04, { type: "highpass", freq: 4200, attack: 0.02, decay: 0.08, gain: 0.04 * g });
      c.tone(out, t + 0.16, { f0: 240 * wobble(0.06), f1: 140, decay: 0.05, gain: 0.1 * g });
      c.click(out, t + 0.17, between(1800, 2300), 0.12 * g, 0.01, 3);
      return;
    case "snip":
      // Cutters closing on a wire: the jaws' bite, the handles meeting, the cut end ringing a hair.
      c.click(out, t, between(3400, 4200), 0.34 * g, 0.006, 6);
      c.burst(out, t, { freq: 2900, q: 3, attack: 0.001, decay: 0.03, gain: 0.1 * g });
      c.tone(out, t + 0.012, { f0: 320 * wobble(0.04), f1: 210, decay: 0.04, gain: 0.12 * g });
      c.ring(out, t + 0.006, between(5200, 5800), [1, 1.5], 0.07, 0.025 * g);
      return;
    default: {
      const run = clamp(cue.amount, 0, 1);
      const f = PITCH.from * (PITCH.to / PITCH.from) ** run;
      c.tone(out, t, { type: "sine", f0: f, attack: 0.002, decay: 0.07, gain: 0.34 * g });
      c.tone(out, t, { type: "square", f0: f, attack: 0.001, decay: 0.012, gain: 0.05 * g });
      if (run > 0.7) c.tone(out, t + 0.002, { type: "sine", f0: f * 1.335, attack: 0.002, decay: 0.05, gain: 0.12 * g });
      c.click(out, t, 4200, 0.06 * g, 0.004, 5);
    }
  }
};

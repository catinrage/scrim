/**
 * Strike's bomb, heard (docs/plan M6.4; the cues are audio/cues-strike.ts', the hands' work is audio/work-sounds.ts'):
 *
 * - **beep** — one beep of the fuse, in CS2's C4 register: a pure electronic tone high up (one sine), thin and short,
 *   gone in under a tenth of a second. Its height never moves: the tempo is the sim's own (the beeps come as `noise`
 *   events, quickening), and the fuse's last seconds — the beeps nearly running into one another — are the whine
 *   before the blast, at the same height;
 * - **key** — a key of the keypad pressed while a plant runs (a code typed in): a crisp plastic click, the key's small
 *   tone under it, soft and short (one of a keypad's few heights), and the key coming back up;
 * - **snip** — the defuse's work: a wire cut, the cutters' small bite and the tick of the jaws meeting.
 *
 * No loops: every voice here is a one-shot that stops by itself.
 */
import type { Recipe } from "./synth-kit";
import { between, wobble } from "./synth-kit";

/** The beep's one height (Hz), and how long it rings down (s). */
const BEEP = { hz: 2730, decay: 0.068 } as const;
/** A keypad's tones (Hz): each press sounds one of them. */
const KEY_TONES = [1209, 1336, 1477, 1633] as const;

export const bomb: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "key": {
      // The plastic cap bottoming out (a crisp tick and its little hollow body), the key's soft tone, the cap back up.
      c.click(out, t, between(3000, 3800), 0.24 * g, 0.006, 3);
      c.tone(out, t, { type: "triangle", f0: 1050 * wobble(0.05), f1: 720, decay: 0.016, gain: 0.07 * g });
      const tone = KEY_TONES[Math.floor(Math.random() * KEY_TONES.length)]!;
      c.tone(out, t + 0.004, { type: "sine", f0: tone, attack: 0.004, decay: 0.075, gain: 0.05 * g });
      c.click(out, t + between(0.075, 0.095), between(2400, 2900), 0.08 * g, 0.005, 3);
      return;
    }
    case "snip":
      // Cutters closing on a wire: the jaws' bite, the handles meeting, the cut end ringing a hair.
      c.click(out, t, between(3400, 4200), 0.34 * g, 0.006, 6);
      c.burst(out, t, { freq: 2900, q: 3, attack: 0.001, decay: 0.03, gain: 0.1 * g });
      c.tone(out, t + 0.012, { f0: 320 * wobble(0.04), f1: 210, decay: 0.04, gain: 0.12 * g });
      c.ring(out, t + 0.006, between(5200, 5800), [1, 1.5], 0.07, 0.025 * g);
      return;
    default:
      // The beep: one clean sine, a quick rise and a quick fall — nothing under it, nothing over it.
      c.tone(out, t, { type: "sine", f0: BEEP.hz, attack: 0.0015, decay: BEEP.decay, gain: 0.3 * g });
  }
};

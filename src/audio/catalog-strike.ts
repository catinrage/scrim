/**
 * Strike's sounds in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): the bomb's beeps — the first,
 * the last, and the fuse's last twenty seconds as the table has them quicken (content/strike-bomb.ts) — and the hands
 * at work on it: the tape of a plant, the cutters of a defuse.
 */
import { C4 } from "../sim/content/strike-bomb";
import { beepGap } from "../sim/strike/bomb-read";
import type { SoundSpec } from "./catalog";

/** The beeps of the fuse's last `span` s, as the table spaces them: each at its gap from the one before, its pitch by how far the fuse has run. */
function fuse(span: number): SoundSpec["cues"] {
  const out: { at: number; cue: { name: "bomb"; variant: string; amount: number; echo: boolean } }[] = [];
  let at = 0;
  while (at < span) {
    const left = span - at;
    out.push({ at, cue: { name: "bomb", variant: "beep", amount: 1 - left / C4.fuse, echo: true } });
    at += beepGap(C4, left);
  }
  return out;
}

const work = (name: string, variant: string, gaps: readonly number[], seconds: number): SoundSpec => ({
  name,
  cues: gaps.map((at, i) => ({ at, cue: { name: "bomb", variant, amount: i / gaps.length } })),
  seconds,
  distance: 1,
});

export const STRIKE_SOUNDS: readonly SoundSpec[] = [
  { name: "bomb-beep-first", cues: [{ at: 0, cue: { name: "bomb", variant: "beep", amount: 0, echo: true } }], seconds: 0.6, distance: 8, room: "yard" },
  { name: "bomb-beep-last", cues: [{ at: 0, cue: { name: "bomb", variant: "beep", amount: 1, echo: true } }], seconds: 0.6, distance: 8, room: "yard" },
  { name: "bomb-fuse-last-20", cues: fuse(20), seconds: 21, distance: 10, room: "yard" },
  work("bomb-plant-tape", "tape", [0.3, 1.1, 1.9, 2.6], 3.4),
  work("bomb-defuse-snip", "snip", [0.8, 2.1, 3.6, 5.2, 6.9], 7.6),
];

/**
 * How Strike's bomb sounds, by its definition's id (BOMBS): the beeps (audio/cues-strike.ts reads these — no code
 * names the bomb), and what the hands are heard doing while a plant or a defuse runs (audio/work-sounds.ts).
 *
 * APPEND ONLY.
 */
import { DEFUSE_BOMB, PLANT_BOMB } from "../../../sim/strike/bomb-types";
import type { WorkSound } from "../heist/sounds";

/** A kind of bomb's beep: how loud it is against a door's latch (1), and the seconds of fuse its pitch is measured over. */
export interface BombSound {
  readonly gain: number;
  readonly fuse: number;
}

export const BOMB_SOUNDS: Readonly<Record<string, BombSound>> = {
  c4: { gain: 1, fuse: 40 },
};

/** The hands at work on the bomb (`Soldier.busy.what`): a strip of tape over three steps while it is planted, cutters at a wire's gaps while it is defused. */
export const BOMB_WORK_SOUNDS: Readonly<Record<string, WorkSound & { readonly cue: "bomb" }>> = {
  [PLANT_BOMB]: { cue: "bomb", rake: "tape", step: "tape", steps: 4, every: [0.55, 0.95], gain: 0.85 },
  [DEFUSE_BOMB]: { cue: "bomb", rake: "snip", step: "snip", steps: 5, every: [0.9, 1.6], gain: 1 },
};

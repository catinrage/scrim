/**
 * How Strike's bomb sounds (audio/cues-strike.ts, audio/work-sounds.ts read these — no code names the bomb): its beeps,
 * by its definition's id (BOMBS); what the hands are heard doing while a plant runs — a code typed on its keypad, by
 * the item planted (the channel's item) — and while a defuse runs — cutters at its wires, by the held E's work.
 *
 * APPEND ONLY.
 */
import { DEFUSE_BOMB } from "../../../sim/strike/bomb-types";
import type { WorkSound } from "../heist/sounds";

/** A kind of bomb's beep: how loud it is against a door's latch (1), and the seconds of fuse its tone is measured over. */
export interface BombSound {
  readonly gain: number;
  readonly fuse: number;
}

export const BOMB_SOUNDS: Readonly<Record<string, BombSound>> = {
  c4: { gain: 1, fuse: 40 },
};

/** Work that is the bomb's: its cue (audio/synth-strike.ts), and no small ticks between its steps where `rake` is "". */
export type BombWork = WorkSound & { readonly cue: "bomb" };

/**
 * The hands at a plant, by the item planted: a code typed on the keypad — seven presses spread over the plant (its eight
 * steps: a press as each of the seven between them passes), nothing between them; let go, the presses stop.
 */
export const ITEM_WORK_SOUNDS: Readonly<Record<string, BombWork>> = {
  c4: { cue: "bomb", rake: "", step: "key", steps: 8, every: [0.2, 0.2], gain: 0.9 },
};

/** The hands at a defuse (`Soldier.busy.what`): cutters at a wire's gaps. */
export const BOMB_WORK_SOUNDS: Readonly<Record<string, BombWork>> = {
  [DEFUSE_BOMB]: { cue: "bomb", rake: "snip", step: "snip", steps: 5, every: [0.9, 1.6], gain: 1 },
};

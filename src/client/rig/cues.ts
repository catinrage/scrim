/**
 * Cues for the rigs (Heist: a bag taken up or put down, rig/work.ts CUES):
 * a short reach some other part of the client asks of a soldier's body — the
 * loot's renderer, as its bag leaves the floor for a back or a back for the
 * floor — kept here by soldier until the soldiers system hands it to the rig
 * (it plays for its style's time from `at`, and is nothing after). Like the
 * live poses (rig/anchors.ts): a table one side fills and the other reads.
 * It is one game's: the soldiers system empties it as it attaches and on a
 * restart (a cue's time is the sim's, which starts over with each match).
 */
import type { RigCue } from "./work";

const CUES = new Map<number, RigCue>();

/** Cue soldier `soldierId`'s body (null: forget its cue). */
export function cueBody(soldierId: number, cue: RigCue | null): void {
  if (cue) CUES.set(soldierId, cue);
  else CUES.delete(soldierId);
}

/** The cue soldier `soldierId`'s body was last given (null: none). */
export const cueOf = (soldierId: number): RigCue | null => CUES.get(soldierId) ?? null;

/** Forget every cue (a restart). */
export const clearCues = (): void => CUES.clear();

/**
 * Strike's bomb, as the cues have it (the handler table is audio/cues.ts): its beeps come as the sim's `noise` events —
 * each from the bomb, put down to whoever planted it —, so they are placed, walled and echoed as every sound is; a
 * fuse that has more to run is a lower beep (`fuseLeft`: what the client knows of the bomb). What the hands sound while
 * they work it is audio/work-sounds.ts'.
 */
import { BOMB_SOUNDS } from "../client/looks/strike/sounds";
import type { SimEventMap } from "../sim/events";
import { makeCue as cue, type Cue, type CueWorld } from "./cue-table";

/** A noise that is a bomb's beep (its definition's sound look): how far the fuse has run (0..1), for the pitch. */
export function bombBeepCues(e: SimEventMap["noise"], w: CueWorld, out: Cue[]): void {
  const sound = BOMB_SOUNDS[e.source];
  if (!sound) return;
  const left = w.fuseLeft?.(e.sourceId);
  const run = left === undefined || left === null ? 0.5 : 1 - Math.min(1, Math.max(0, left / sound.fuse));
  out.push(cue("bomb", e.x, e.y, { z: e.z, variant: "beep", amount: run, gain: sound.gain, echo: true, local: e.by === w.localId, source: e.by }));
}

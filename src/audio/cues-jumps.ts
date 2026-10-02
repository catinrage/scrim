/**
 * Jumps heard (the sim's `warp` and `warpFail`, sim/warp.ts): the handlers audio/cues.ts lists for them. What a jump
 * sounds like is the look of the item that made it (`SoundLook.warp`: a rift, a swap, a rewind — audio/synth-warp.ts);
 * an item without one jumps in silence. No item is named here.
 *
 * A jump is heard where the soldier left (`<sound>-out`: the air closing) and where it comes out (`<sound>-in`); a
 * swap, which is two jumps crossing, only where each of the two comes out. One that could not be is heard where it
 * would have landed (`<sound>-fail`) — one that never began (sim/warp.ts `neverBegan`: still charging, no past yet)
 * only by whoever asked for it. A bolt that carries a jump is heard as it leaves the hand (`<sound>-fire`: its
 * look's launch sound `bolt`).
 *
 * Forces heard too (the sim's `field` and `fieldEnd`, sim/forces/forces.ts; `SoundLook.field`, audio/synth-field.ts):
 * where a field begins to hold (`<sound>-open`, for as long as it will: `amount`) and where it ends (`<sound>-pop`).
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { neverBegan } from "../sim/warp";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** The height a jump sounds at (m): a body's middle. */
const BODY_Z = 1;

export function warpCues(e: SimEventMap["warp"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sound.warp;
  if (!sound) return;
  const local = e.soldierId === w.localId;
  if (e.how !== "swap") out.push(makeCue("warp", e.x, e.y, { z: BODY_Z, weapon: e.item, variant: `${sound}-out`, local, source: e.soldierId }));
  out.push(makeCue("warp", e.x2, e.y2, { z: BODY_Z, weapon: e.item, variant: `${sound}-in`, local, echo: true, source: e.soldierId }));
}

/** A bolt of a jump leaving the hand (a `launch` of an item whose launch sound is `bolt`): its jump's `-fire`. */
export function boltCues(e: SimEventMap["launch"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sound.warp;
  if (sound) out.push(makeCue("warp", e.x, e.y, { z: e.z, weapon: e.item, variant: `${sound}-fire`, local: e.soldierId === w.localId, source: e.soldierId }));
}

export function warpFailCues(e: SimEventMap["warpFail"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sound.warp;
  const local = e.soldierId === w.localId;
  if (!sound || (neverBegan(e.reason) && !local)) return;
  out.push(makeCue("warp", e.x, e.y, { z: e.z, weapon: e.item, variant: `${sound}-fail`, local, gain: 0.8 }));
}

/** A field begins to hold (`field`): its `-open`, voiced for as long as it will hold. */
export function fieldCues(e: SimEventMap["field"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sound.field;
  if (sound) out.push(makeCue("field", e.x, e.y, { z: e.z, weapon: e.item, variant: `${sound}-open`, amount: e.time, local: e.ownerId === w.localId, source: e.ownerId }));
}

/** A field is over (`fieldEnd`): its `-pop`. */
export function fieldEndCues(e: SimEventMap["fieldEnd"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sound.field;
  if (sound) out.push(makeCue("field", e.x, e.y, { z: e.z, weapon: e.item, variant: `${sound}-pop`, local: e.ownerId === w.localId, echo: true, source: e.ownerId }));
}

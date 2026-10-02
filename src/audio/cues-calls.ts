/**
 * What is called down out of the sky, heard (the sim's `call` action, sim/items/call.ts): the handlers audio/cues.ts
 * lists for it. What a call sounds like is the look of the item that made it (its `nature.call.sound`: a scroll —
 * audio/synth-call.ts); an item without one calls in silence. No item is named here.
 *
 * A call is heard at its caller: `<sound>-read` as its channel starts (`busy`, for as long as it takes), `<sound>-cast`
 * as the call is made (`use`), and — by the caller alone — `<sound>-deny` on a point it cannot be called on
 * (`callRefused`). What comes down is heard where it will strike, as its own look says (`ProjectileLook.incoming`:
 * a `meteor`), for as long as it is on its way (`incoming`).
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** The height a call sounds at (m): the hands. */
const HANDS_Z = 1.2;
/** The height what comes down is heard at (m): over where it will strike. */
export const FALL_Z = 6;

/** A call's channel starts (`busy` "start" of a `call`): its item's `-read`, for as long as the reading takes. True when it sounded. */
export function callReadCues(e: SimEventMap["busy"], w: CueWorld, out: Cue[]): boolean {
  const sound = lookOf(e.item)?.nature?.call?.sound;
  const at = sound ? w.soldierAt(e.soldierId) : null;
  if (!sound || !at) return false;
  out.push(makeCue("call", at.x, at.y, { z: HANDS_Z, weapon: e.item, variant: `${sound}-read`, amount: e.time, local: e.soldierId === w.localId, source: e.soldierId }));
  return true;
}

/** The call is made (`use` of an item that calls): its `-cast`. True when it sounded. */
export function callCastCues(e: SimEventMap["use"], w: CueWorld, out: Cue[]): boolean {
  const sound = lookOf(e.item)?.nature?.call?.sound;
  const at = sound ? w.soldierAt(e.soldierId) : null;
  if (!sound || !at) return false;
  out.push(makeCue("call", at.x, at.y, { z: HANDS_Z, weapon: e.item, variant: `${sound}-cast`, local: e.soldierId === w.localId, echo: true, source: e.soldierId }));
  return true;
}

/** A call that could not be (`callRefused`): its `-deny`, in its caller's ears alone. */
export function callRefusedCues(e: SimEventMap["callRefused"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.nature?.call?.sound;
  const at = sound && e.soldierId === w.localId ? w.soldierAt(e.soldierId) : null;
  if (sound && at) out.push(makeCue("call", at.x, at.y, { z: HANDS_Z, weapon: e.item, variant: `${sound}-deny`, local: true, gain: 0.8 }));
}

/**
 * What is raised, heard (the sim's `raise` action, sim/items/raise.ts; sim/summons/): the handlers audio/cues.ts
 * lists for it. What a raise sounds like is the look of the item that makes it (its `nature.raise.sound`:
 * audio/synth-raise.ts); an item without one raises in silence. No item is named here.
 *
 * Heard at the caller: `<sound>-call` as its channel starts (`busy`, for as long as it takes), `<sound>-cast` as the
 * body is raised (`use`), and — by the caller alone — `<sound>-deny` on a spot with no body it may raise
 * (`callRefused`). Heard at the body: `<sound>-rise` as it stands up (`raise`, for as long as that takes). And where
 * what it raised falls — its time up, or killed — `<sound>-fall` (a `death` whose victim was a summon), in place of a
 * body's fall.
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** The height a call sounds at (m): the hands; and a body on the floor, what stands up from it. */
const HANDS_Z = 1.2;
const BODY_Z = 0.5;

const soundOf = (item: string): string | undefined => lookOf(item)?.nature?.raise?.sound;

/** A raise's channel starts (`busy` "start" of a `raise`): its item's `-call`, for as long as the call takes. True when it sounded. */
export function raiseCallCues(e: SimEventMap["busy"], w: CueWorld, out: Cue[]): boolean {
  const sound = soundOf(e.item);
  const at = sound ? w.soldierAt(e.soldierId) : null;
  if (!sound || !at) return false;
  out.push(makeCue("raise", at.x, at.y, { z: HANDS_Z, weapon: e.item, variant: `${sound}-call`, amount: e.time, local: e.soldierId === w.localId, source: e.soldierId }));
  return true;
}

/** The body is raised (`use` of an item that raises): its `-cast`. True when it sounded. */
export function raiseCastCues(e: SimEventMap["use"], w: CueWorld, out: Cue[]): boolean {
  const sound = soundOf(e.item);
  const at = sound ? w.soldierAt(e.soldierId) : null;
  if (!sound || !at) return false;
  out.push(makeCue("raise", at.x, at.y, { z: HANDS_Z, weapon: e.item, variant: `${sound}-cast`, local: e.soldierId === w.localId, source: e.soldierId }));
  return true;
}

/** No body to raise there (`callRefused` of an item that raises): its `-deny`, in its caller's ears alone. True when the item is one that raises. */
export function raiseRefusedCues(e: SimEventMap["callRefused"], w: CueWorld, out: Cue[]): boolean {
  const sound = soundOf(e.item);
  if (!sound) return false;
  const at = e.soldierId === w.localId ? w.soldierAt(e.soldierId) : null;
  if (at) out.push(makeCue("raise", at.x, at.y, { z: HANDS_Z, weapon: e.item, variant: `${sound}-deny`, local: true, gain: 0.8 }));
  return true;
}

/** It stands up where the body lay (`raise`): its `-rise`, for as long as that takes. */
export function raiseCues(e: SimEventMap["raise"], w: CueWorld, out: Cue[]): void {
  const sound = soundOf(e.item);
  if (sound) out.push(makeCue("raise", e.x, e.y, { z: BODY_Z, weapon: e.item, variant: `${sound}-rise`, amount: e.rise, local: e.soldierId === w.localId, source: e.summonId }));
}

/** What an item raised falls (`death` of a summon): its `-fall`. True when it sounded (false: a body's fall, as ever). */
export function summonFallCues(e: SimEventMap["death"], w: CueWorld, out: Cue[], delay: number): boolean {
  const sound = e.summon === undefined ? undefined : soundOf(e.summon);
  if (!sound) return false;
  out.push(makeCue("raise", e.x, e.y, { z: BODY_Z, weapon: e.summon ?? null, variant: `${sound}-fall`, delay, local: e.killerId === w.localId, source: e.victimId }));
  return true;
}

/**
 * A blade that drinks, heard (the sim's `leech`, sim/melee/leech.ts): the handler audio/cues.ts lists for it. What a
 * leech sounds like is the look of the item that struck (`nature.leech.sound`: audio/synth-leech.ts); a blade
 * without one drinks in silence. No item is named here.
 *
 * Heard twice: `<sound>-take` at the wound as the blow lands, as loud as what it took; and — when its wielder got
 * something back — `<sound>-fill` at the wielder, when what was taken has flown to it (its look's `time`).
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** The height the life arrives at (m): the wielder's chest. */
const CHEST_Z = 1.2;

export function leechCues(e: SimEventMap["leech"], w: CueWorld, out: Cue[]): void {
  const look = lookOf(e.item)?.nature?.leech;
  if (!look) return;
  const local = e.soldierId === w.localId || e.targetId === w.localId;
  out.push(makeCue("leech", e.x, e.y, { z: e.z, weapon: e.item, variant: `${look.sound}-take`, amount: e.taken, local, source: e.soldierId }));
  const at = e.healed > 0 ? w.soldierAt(e.soldierId) : null;
  if (at) out.push(makeCue("leech", at.x, at.y, { z: CHEST_Z, weapon: e.item, variant: `${look.sound}-fill`, amount: e.healed * 2, delay: look.time, local: e.soldierId === w.localId, source: e.soldierId }));
}

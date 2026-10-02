/**
 * A plate that reflects, heard (the sim's `reflect`, sim/melee/reflect.ts): the handler audio/cues.ts lists for it.
 * What a mirror sounds like is the look of the shield whose plate it is (`nature.mirror.sound`:
 * audio/synth-reflect.ts); a plate without one throws things back in silence. No item is named here.
 *
 * Heard at the plate when what it threw back reaches it — a round, as its tracer arrives (as a blow on a body or a
 * shield is): `<sound>-round`, a shell's pellets `<sound>-pellet` (merged into one, as their blows are); what
 * flies, at once: `<sound>-rocket` — and, when throwing it back broke the mirror, `<sound>-break` right after.
 */
import { firesPellets, lookOf } from "../client/looks";
import { legTime } from "../client/tracer";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

export function reflectCues(e: SimEventMap["reflect"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.nature?.mirror?.sound;
  if (!sound) return;
  const local = e.soldierId === w.localId || e.attackerId === w.localId;
  const round = e.what === "round";
  // A round is heard when it gets there: its first leg's flight from the muzzle, a later leg's from where that began.
  const muzzle = round ? (w.muzzleOf?.(e.attackerId) ?? null) : null;
  const delay = muzzle ? legTime(w.legOf?.(e.attackerId), muzzle.x, muzzle.y, e.x, e.y) : 0;
  const variant = !round ? "rocket" : firesPellets(e.source) ? "pellet" : "round";
  out.push(makeCue("reflect", e.x, e.y, { z: e.z, weapon: e.item, variant: `${sound}-${variant}`, local, delay, source: e.soldierId }));
  if (e.broke) out.push(makeCue("reflect", e.x, e.y, { z: e.z, weapon: e.item, variant: `${sound}-break`, local, delay: delay + 0.01, source: e.soldierId }));
}

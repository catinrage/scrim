/**
 * What an area raises, heard (the sim's `AreaDef.raises`, sim/areas/raise.ts: a hedge): the handlers audio/cues.ts
 * lists for it. What one sounds like is its area look's (`hedge.sound`: audio/synth-hedge.ts); an area without one
 * raises in silence. No area is named here.
 *
 * Heard where the area is: `<sound>-grow` as it starts (`area`, for as long as it grows: its definition's swell),
 * and as it ends (`areaEnd`) `<sound>-burn` when fire took it, `<sound>-wither` any other way.
 */
import { areaLookOf } from "../client/looks/area-looks";
import { AREAS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** The height a hedge sounds at (m): half way up it. */
const HEDGE_Z = 0.5;

/** An area that raises a hedge starts: its `-grow`. True when it sounded. */
export function hedgeGrowCues(e: SimEventMap["area"], w: CueWorld, out: Cue[]): boolean {
  const sound = areaLookOf(e.def).hedge?.sound;
  if (!sound) return false;
  out.push(makeCue("hedge", e.x, e.y, { z: HEDGE_Z, weapon: e.item, variant: `${sound}-grow`, amount: AREAS.find(e.def)?.swell ?? 1, local: e.owner === w.localId, source: e.areaId }));
  return true;
}

/** It ends: burned away, or withered. True when it sounded. */
export function hedgeEndCues(e: SimEventMap["areaEnd"], out: Cue[]): boolean {
  const sound = areaLookOf(e.def).hedge?.sound;
  if (!sound) return false;
  out.push(makeCue("hedge", e.x, e.y, { z: HEDGE_Z, variant: `${sound}-${e.reason === "burned" ? "burn" : "wither"}`, source: e.areaId }));
  return true;
}

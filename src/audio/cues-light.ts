/**
 * Light and shadow heard: the handlers audio/cues.ts lists for what darkness and the lights that burn it do. What
 * sounds is a look — an item's (`sound`), an area's (`dark`); no item is named here. The recipes: audio/synth-light.ts.
 *
 * - **A darkness breaking out** (an `area` whose item's look shatters "dark"): its glass and the air going in after
 *   the light, where it starts; carrying and echoing as a small blast does.
 * - **sear**: darkness burnt by a searing light hisses where the hole opens — every beat the light stands in it.
 * - **A darkness burnt away** (its `areaEnd` "burnt"): the last of it going up.
 * - **A column of light** (an area with a `column` look): heard coming down where it lands, carrying as a small
 *   blast does, and letting go as it ends; while it stands its loop is the fire loops' (audio/fire-loops.ts: its
 *   area look's `voice`).
 */
import { lookOf } from "../client/looks";
import { areaLookOf } from "../client/looks/area-looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** A darkness breaking out of what held it (its item's `shatter: "dark"`). */
export function darkOpenCues(e: SimEventMap["area"], w: CueWorld, out: Cue[]): void {
  out.push(makeCue("dark", e.x, e.y, { z: 0.2, weapon: e.item, variant: "open", echo: true, local: e.owner === w.localId }));
}

export function searCues(e: SimEventMap["sear"], w: CueWorld, out: Cue[]): void {
  if (!areaLookOf(e.def).dark) return;
  out.push(makeCue("dark", e.x, e.y, { z: 1, weapon: lookOf(e.item) ? e.item : null, variant: "sear", gain: 0.8, local: e.owner === w.localId }));
}

/** A darkness burnt away. */
export function darkEndCues(e: SimEventMap["areaEnd"], _w: CueWorld, out: Cue[]): void {
  if (e.reason === "burnt" && areaLookOf(e.def).dark) out.push(makeCue("dark", e.x, e.y, { z: 1, variant: "burnt" }));
}

/** A column of light coming down (its `area`). */
export function columnCues(e: SimEventMap["area"], w: CueWorld, out: Cue[]): void {
  if (!areaLookOf(e.def).column) return;
  out.push(makeCue("sun", e.x, e.y, { z: 0.5, weapon: lookOf(e.item) ? e.item : null, variant: "call", echo: true, local: e.owner === w.localId, source: e.owner }));
}

/** A column of light letting go (its `areaEnd`). */
export function columnEndCues(e: SimEventMap["areaEnd"], _w: CueWorld, out: Cue[]): void {
  if (areaLookOf(e.def).column) out.push(makeCue("sun", e.x, e.y, { z: 0.5, variant: "gone" }));
}

/**
 * The elements heard (surfaces and the elements): the handlers audio/cues.ts lists for a bolt of lightning and its
 * arcs. What sounds as lightning is an item's look (its `elements.lightning`); a beam without one is its loops'
 * (audio/beam-loops.ts). No item is named here.
 *
 * A bolt is heard where it leaves — its crack and its thunder, carrying as a heavy shot does — and where it lands, a
 * snap; an arc where it goes in, a little higher each jump.
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

export function lightningCues(e: SimEventMap["beam"], w: CueWorld, out: Cue[]): void {
  if (!lookOf(e.item)?.elements?.lightning) return;
  const local = e.soldierId === w.localId;
  if (e.hop === 0) out.push(makeCue("thunder", e.x0, e.y0, { z: e.z0, weapon: e.item, variant: "bolt", echo: true, local, source: e.soldierId }));
  if (e.end !== "range" && e.end !== "portal") out.push(makeCue("thunder", e.x1, e.y1, { z: e.z1, weapon: e.item, variant: "strike", local }));
}

export function arcCues(e: SimEventMap["arc"], w: CueWorld, out: Cue[]): void {
  out.push(makeCue("thunder", e.x1, e.y1, { z: e.z1, weapon: e.item, variant: "arc", amount: e.jump, local: e.soldierId === w.localId }));
}

/**
 * The elements heard (surfaces and the elements): the handlers audio/cues.ts lists for a bolt of lightning, its arcs
 * and a gust of wind. What sounds as lightning is an item's look (its `elements.lightning`); a beam without one is
 * its loops' (audio/beam-loops.ts). No item is named here.
 *
 * A bolt is heard where it leaves — its crack and its thunder, carrying as a heavy shot does — and where it lands, a
 * snap; an arc where it goes in, a little higher each jump. A gust where it leaves: the fan's snap and the rush of
 * air, fuller when it moved something.
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

export function lightningCues(e: SimEventMap["beam"], w: CueWorld, out: Cue[]): void {
  const look = lookOf(e.item)?.elements?.lightning;
  if (!look) return;
  const local = e.soldierId === w.localId;
  // (A coil's discharge is its snap alone — its look's `sound` —: no thunder rolls off it, nothing echoes.)
  const zap = look.sound === "zap";
  if (e.hop === 0) out.push(makeCue("thunder", e.x0, e.y0, { z: e.z0, weapon: e.item, variant: zap ? "zap" : "bolt", echo: !zap, local, source: e.soldierId }));
  if (e.end !== "range" && e.end !== "portal") out.push(makeCue("thunder", e.x1, e.y1, { z: e.z1, weapon: e.item, variant: "strike", local }));
}

export function arcCues(e: SimEventMap["arc"], w: CueWorld, out: Cue[]): void {
  out.push(makeCue("thunder", e.x1, e.y1, { z: e.z1, weapon: e.item, variant: "arc", amount: e.jump, local: e.soldierId === w.localId }));
}

export function gustCues(e: SimEventMap["gust"], w: CueWorld, out: Cue[]): void {
  const moved = e.soldiers + e.loose + e.areas;
  out.push(makeCue("gust", e.x, e.y, { z: e.z, weapon: e.item, amount: Math.min(1, moved / 2), local: e.soldierId === w.localId, source: e.soldierId }));
}

/**
 * Buildings heard (Buildings: sim/build/; audio/synth-build.ts): the cues of the `building`, `buildingHit`,
 * `buildingWrecked` and `buildRefused` events — out of the handler table (audio/cues.ts), as the heist's are. What a
 * building sounds like is what its look says it is made of (client/looks/buildings/ `surface`). A builder's blows
 * are not events: the director follows the hands (audio/build-sounds.ts).
 */
import { BUILDING_LOOKS } from "../client/looks/buildings";
import type { SimEventMap } from "../sim/events";
import type { Surface } from "../sim/map-types";
import { makeCue as cue, type Cue, type CueWorld } from "./cue-table";

/** A building's material as the recipes hear it (null: a building nobody dressed — it sounds of timber). */
export function buildingSurface(def: string): Surface | null {
  const made = BUILDING_LOOKS.find(def)?.surface;
  return made === undefined ? null : made === "canvas" ? "cloth" : made === "concrete" ? "stone" : made;
}

/** What a `building` event's `what` sounds as (a `build` cue's variant); the rest are silent or another cue's. */
const SAID: Readonly<Record<string, string>> = { site: "site", built: "built", repaired: "repaired", dismantled: "dismantled", fitted: "fitted" };
/** What a sentry says of itself (appended, batch 2: sim/build/sentry-brain.ts), as a `build` cue's variant (audio/synth-sentry.ts), and the height it sounds at (m: its head). */
const SENTRY_SAID: Readonly<Record<string, string>> = { alert: "sentry-alert", empty: "sentry-empty", loaded: "sentry-loaded" };
const HEAD_Z = 1.1;
/** A round on a building this hard (hit points) rings at full. */
const HARD_HIT = 14;

export function buildingCues(e: SimEventMap["building"], w: CueWorld, out: Cue[]): void {
  const surface = buildingSurface(e.def);
  const local = e.by === w.localId;
  const said = SAID[e.what];
  if (said) {
    out.push(cue("build", e.x, e.y, { z: 0.6, variant: said, surface, local }));
    return;
  }
  const sentry = SENTRY_SAID[e.what];
  if (sentry) {
    out.push(cue("build", e.x, e.y, { z: HEAD_Z, variant: sentry, surface }));
    return;
  }
  // Its switch thrown: a breaker's clack, the mains coming up or dying away. Its head shot out: the glass.
  if (e.what === "on" || e.what === "off") out.push(cue("switch", e.x, e.y, { z: 0.9, variant: "breaker", amount: e.what === "on" ? 1 : 0, local }));
  else if (e.what === "head") out.push(cue("build", e.x, e.y, { z: 3, variant: "glass", surface }));
}

export function buildingHitCues(e: SimEventMap["buildingHit"], _w: CueWorld, out: Cue[]): void {
  // A blast is heard as the blast; a friend's blow that did nothing still knocks.
  if (e.damageType === "explosive") return;
  out.push(cue("build", e.x, e.y, { z: e.z, variant: "hit", surface: e.head ? "metal" : buildingSurface(e.def), amount: e.damage / HARD_HIT, source: e.attackerId }));
}

export function buildingWreckedCues(e: SimEventMap["buildingWrecked"], _w: CueWorld, out: Cue[]): void {
  out.push(cue("build", e.x, e.y, { z: 0.8, variant: "wreck", surface: buildingSurface(e.def), amount: e.progress, gain: 1.5, echo: true }));
}

/** A plan that could not stand: heard by whoever held it up, in its own head. */
export function buildRefusedCues(e: SimEventMap["buildRefused"], w: CueWorld, out: Cue[]): void {
  if (e.soldierId === w.localId) out.push(cue("build", e.x, e.y, { positional: false, local: true, variant: "refused" }));
}

/**
 * Buildings heard (Buildings: sim/build/; audio/synth-build.ts): the cues of the `building`, `buildingHit`,
 * `buildingWrecked` and `buildRefused` events — out of the handler table (audio/cues.ts), as the heist's are. What a
 * building sounds like is what its look says it is made of (client/looks/buildings/ `surface`). A builder's blows
 * and a ladder's rungs are not events: the director follows the hands (audio/build-sounds.ts).
 *
 * A tile building (sandbags, a wall, a gate: sim/build/types.ts `TileGeometry`) is solid where it stands: a sound
 * placed in its tile would reach every ear as through a wall. What it says sounds from over its top (`soundHeight`),
 * and a round on it from just outside the face it struck.
 */
import { BUILDING_LOOKS } from "../client/looks/buildings";
import type { WorkDef, WorkKind } from "../sim/build/types";
import { BUILDINGS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import type { Surface } from "../sim/map-types";
import { makeCue as cue, type Cue, type CueWorld } from "./cue-table";

/** A building's material as the recipes hear it (null: a building nobody dressed — it sounds of timber). */
export function buildingSurface(def: string): Surface | null {
  const made = BUILDING_LOOKS.find(def)?.surface;
  return made === undefined ? null : made === "canvas" ? "cloth" : made === "concrete" ? "stone" : made;
}

/**
 * How far over a tile building's top it sounds (m): enough that an ear right beside a wall 2.2 m tall still has a
 * clear line to it.
 */
const OVER_TOP = 1.5;
/** How far back along its path a round on a tile building is heard (m): outside the tile it struck. */
const OFF_FACE = 0.06;

/** Is building `def` a wall of its own tiles (the map's height grid raised), not a box standing on the floor? */
const isWall = (def: string): boolean => BUILDINGS.find(def)?.geometry.kind === "tile";
/** Is building `def`'s steel plate, not sheet (its look says: a round on it clangs)? */
const isPlate = (def: string): boolean => BUILDING_LOOKS.find(def)?.plate === true;

/** The height (m) a sound of building `def` is placed at: `z` — over its top, when it is a wall of its own tiles. */
export function soundHeight(def: string, z: number): number {
  const g = BUILDINGS.find(def)?.geometry;
  return g?.kind === "tile" ? Math.max(z, g.height + OVER_TOP) : z;
}

/** The work of kind `kind` in building `def`'s definition, if it has one. */
function workOf<K extends WorkKind>(def: string, kind: K): Extract<WorkDef, { kind: K }> | undefined {
  return BUILDINGS.find(def)?.works.find((w): w is Extract<WorkDef, { kind: K }> => w.kind === kind);
}

/** What a `building` event's `what` sounds as (a `build` cue's variant); the rest are silent or another cue's. */
const SAID: Readonly<Record<string, string>> = { site: "site", built: "built", repaired: "repaired", dismantled: "dismantled", fitted: "fitted", staked: "staked" };
/** What a sentry says of itself (appended, batch 2: sim/build/sentry-brain.ts), as a `build` cue's variant (audio/synth-sentry.ts), and the height it sounds at (m: its head). */
const SENTRY_SAID: Readonly<Record<string, string>> = { alert: "sentry-alert", empty: "sentry-empty", loaded: "sentry-loaded" };
/** What batch 4's intel & power buildings say (sim/build/work-power.ts, work-camera.ts, work-listener.ts). */
const INTEL_SAID: Readonly<Record<string, { readonly variant: string; readonly z: number }>> = {
  "gen-on": { variant: "gen-on", z: 0.7 },
  spot: { variant: "camera-spot", z: 2.4 },
  hear: { variant: "listener-ping", z: 1.4 },
  // appended (batch 4 remainder & batch 5: support & arcane)
  "stack-puff": { variant: "stack-puff", z: 1.9 },
  "beacon-spawn": { variant: "beacon-spawn", z: 1.0 },
  "ward-pulse": { variant: "ward-pulse", z: 0.8 },
  "mirror-beam": { variant: "mirror-beam", z: 1.6 },
  "obelisk-pulse": { variant: "obelisk-pulse", z: 1.6 },
};
const HEAD_Z = 1.1;
/** A round on a building this hard (hit points) rings at full. */
const HARD_HIT = 14;

/**
 * What the walls-and-ground buildings say of themselves (appended, batch 3: sim/build/work-gate.ts, work-snare.ts,
 * work-platform.ts, work-pad.ts; audio/synth-ground.ts): the heights their sounds are placed at (m) — a gate's
 * leaf, the legs wire catches, a body's middle, a pad's plate — and their levels.
 */
const LEAF_Z = 1.1;
const LEGS_Z = 0.6;
const BODY_Z = 1;
const PLATE_Z = 0.3;
/** A gate's slide and its clang are its tell: they carry. */
const GATE_GAIN = 1.2;
/** Wire in one's own clothes is louder than in another's. */
const OWN_SNAG = 1.3;
/**
 * Coming off a ladder: the first boot down this heavily, the second this long after it (s) and this heavily — one's
 * own a little under another's, as one's own steps are (audio/cues.ts `step`).
 */
const LANDING = { first: 1.3, apart: 0.07, second: 1, own: 0.8 } as const;
/** Its own jump, in the rider's ears: the snap where it left at this level, its arrival at this one, this much later (s). */
const OWN_JUMP = { sent: 0.6, received: 0.8, after: 0.04 } as const;

/** Batch 3's `building` events (see above); false: `e` is none of them. */
function groundCues(e: SimEventMap["building"], w: CueWorld, surface: Surface | null, out: Cue[]): boolean {
  const local = e.by === w.localId;
  switch (e.what) {
    // A gate's leaf starts to slide for the friend it opens for — for as long as its definition says —, and is home.
    case "open":
      out.push(cue("build", e.x, e.y, { z: soundHeight(e.def, LEAF_Z), variant: "gate-open", surface, amount: workOf(e.def, "gate")?.slide ?? 0, gain: GATE_GAIN, local }));
      return true;
    // Its leaf starts back — the same slide, with no bolt and no stop: its stop is the clang.
    case "closing":
      out.push(cue("build", e.x, e.y, { z: soundHeight(e.def, LEAF_Z), variant: "gate-close", surface, amount: workOf(e.def, "gate")?.slide ?? 0, gain: GATE_GAIN, local }));
      return true;
    case "shut":
      out.push(cue("build", e.x, e.y, { z: soundHeight(e.def, LEAF_Z), variant: "gate-shut", surface, gain: GATE_GAIN, echo: true, local }));
      return true;
    // A barb catches whoever pushes through: heard at the body, louder in its own ears.
    case "snag": {
      const at = w.soldierAt(e.by) ?? e;
      out.push(cue("build", at.x, at.y, { z: LEGS_Z, variant: "snag", surface, gain: local ? OWN_SNAG : 1, local }));
      return true;
    }
    // A ladder climbed: boots on the deck, at its height, where the climber stands now.
    case "climbed": {
      const at = w.soldierAt(e.by) ?? e;
      out.push(cue("build", at.x, at.y, { z: workOf(e.def, "platform")?.z ?? BODY_Z, variant: "climbed", surface, local }));
      return true;
    }
    // Down it: two boots on the ground at its foot, on whatever floor is there (a step's own sound).
    case "climbed-down": {
      const at = w.soldierAt(e.by) ?? e;
      const floor = w.floorSurface(at.x, at.y);
      const k = local ? LANDING.own : 1;
      out.push(cue("step", at.x, at.y, { surface: floor, variant: "0", gain: LANDING.first * k, local }));
      out.push(cue("step", at.x, at.y, { surface: floor, variant: "1", gain: LANDING.second * k, delay: LANDING.apart, local }));
      return true;
    }
    // No room at the ladder's foot: a dull refusal, in the head of whoever tried.
    case "no-room":
      if (local) out.push(cue("build", e.x, e.y, { positional: false, local: true, variant: "refused" }));
      return true;
    // A teleporter's entrance counts for whoever stands on it (for as long as its definition says), sends it, or
    // finds no room at the far end; its exit receives.
    case "charging":
      out.push(cue("build", e.x, e.y, { z: PLATE_Z, variant: "pad-charging", surface, amount: workOf(e.def, "pad")?.dwell ?? 0, local }));
      return true;
    case "sent":
      out.push(cue("build", e.x, e.y, { z: BODY_Z, variant: "pad-sent", surface, gain: local ? OWN_JUMP.sent : 1, local }));
      return true;
    case "received":
      // The rider itself is there now: it hears its arrival in its own head, not from where it stood a moment ago.
      if (local) out.push(cue("build", e.x, e.y, { z: BODY_Z, positional: false, variant: "pad-received", surface, gain: OWN_JUMP.received, delay: OWN_JUMP.after, echo: true, local: true }));
      else out.push(cue("build", e.x, e.y, { z: BODY_Z, variant: "pad-received", surface, echo: true }));
      return true;
    case "jammed":
      out.push(cue("build", e.x, e.y, { z: PLATE_Z, variant: "pad-jammed", surface, local }));
      return true;
    default:
      return false;
  }
}

export function buildingCues(e: SimEventMap["building"], w: CueWorld, out: Cue[]): void {
  const surface = buildingSurface(e.def);
  const local = e.by === w.localId;
  const said = SAID[e.what];
  if (said) {
    // What anyone may cut (wire) is not unbolted: it is cut.
    const variant = e.what === "dismantled" && BUILDINGS.find(e.def)?.cut ? "cut" : said;
    out.push(cue("build", e.x, e.y, { z: soundHeight(e.def, 0.6), variant, surface, local }));
    return;
  }
  const sentry = SENTRY_SAID[e.what];
  if (sentry) {
    out.push(cue("build", e.x, e.y, { z: HEAD_Z, variant: sentry, surface }));
    return;
  }
  const intel = INTEL_SAID[e.what];
  if (intel) {
    out.push(cue("build", e.x, e.y, { z: intel.z, variant: intel.variant, surface }));
    return;
  }
  if (groundCues(e, w, surface, out)) return;
  // Its switch thrown: a breaker's clack, the mains coming up or dying away. Its head shot out: the glass.
  if (e.what === "on" || e.what === "off") out.push(cue("switch", e.x, e.y, { z: 0.9, variant: "breaker", amount: e.what === "on" ? 1 : 0, local }));
  else if (e.what === "head") out.push(cue("build", e.x, e.y, { z: 3, variant: "glass", surface }));
}

export function buildingHitCues(e: SimEventMap["buildingHit"], _w: CueWorld, out: Cue[]): void {
  // A blast is heard as the blast; a friend's blow that did nothing still knocks.
  if (e.damageType === "explosive") return;
  const surface = e.head ? "metal" : buildingSurface(e.def);
  const amount = e.damage / HARD_HIT;
  // Plate is not sheet: it clangs (the look says which its steel is).
  const variant = !e.head && isPlate(e.def) ? "plate" : "hit";
  if (!isWall(e.def)) {
    out.push(cue("build", e.x, e.y, { z: e.z, variant, surface, amount, source: e.attackerId }));
    return;
  }
  // On a wall of its own tiles: heard from just outside the face it struck (its tile is solid).
  const x = e.x - Math.cos(e.angle) * OFF_FACE;
  const y = e.y - Math.sin(e.angle) * OFF_FACE;
  out.push(cue("build", x, y, { z: e.z, variant, surface, amount, source: e.attackerId }));
}

export function buildingWreckedCues(e: SimEventMap["buildingWrecked"], _w: CueWorld, out: Cue[]): void {
  out.push(cue("build", e.x, e.y, { z: soundHeight(e.def, 0.8), variant: "wreck", surface: buildingSurface(e.def), amount: e.progress, gain: 1.5, echo: true }));
}

/** A plan that could not stand: heard by whoever held it up, in its own head. */
export function buildRefusedCues(e: SimEventMap["buildRefused"], w: CueWorld, out: Cue[]): void {
  if (e.soldierId === w.localId) out.push(cue("build", e.x, e.y, { positional: false, local: true, variant: "refused" }));
}

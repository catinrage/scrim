/**
 * How bodies resist blows (docs/design/foundation.md §3.4, F2). A soldier's
 * kevlar takes half of every blow of a type body armour stops (floored, while
 * `Soldier.armour` lasts); a training dummy is a soldier without armour.
 * Both take a round harder through the centre than at the edge (BODY_ZONES).
 * The hulls (for phase 8's vehicles; nothing uses them yet) resist by the
 * face a blow strikes: its armour class against the blow's penetration
 * (sim/damage/profiles.ts `throughArmour`). APPEND-ONLY: a new profile goes
 * at the end.
 */
import type { ResistanceProfile } from "../damage/types";
import { DAMAGE_TYPE_DEFS } from "./damage-types";

/** Share of an armour-taking blow a soldier's kevlar absorbs while it lasts. */
export const KEVLAR_ABSORB = 0.5;

/**
 * What a helmet makes of a round through each hit zone, in place of the zone's own scale (docs/plan M6.3: "the helmet
 * reduces the centre-hit multiplier, since the game's headshot is a centre hit"): the centre's ×1.25 is ×1 — a body
 * hit. The other zones are as they were.
 */
export const HELMET_ZONES: Readonly<Record<string, number>> = { centre: 1 };

/**
 * A body's hit zones (the user: "hitting the centre of a character's model
 * should do more damage; hitting the side less — not that much, but
 * impactful"): its width in three equal bands by how far off the centre a
 * round passes, ×1.25 / ×1 / ×0.75 — even over the width, so a round's
 * damage on average is what it was.
 */
export const BODY_ZONES = [
  { id: "centre", within: 1 / 3, scale: 1.25, headshot: true },
  { id: "body", within: 2 / 3, scale: 1 },
  { id: "graze", within: 1, scale: 0.75 },
] as const;

export const PROFILE_DEFS: readonly ResistanceProfile[] = [
  // Kevlar takes the types whose definitions say body armour stops them: one list, the damage types'.
  { id: "soldier", armour: { absorb: KEVLAR_ABSORB, types: DAMAGE_TYPE_DEFS.filter((t) => t.armour).map((t) => t.id), helmet: HELMET_ZONES }, zones: BODY_ZONES },
  { id: "dummy", zones: BODY_ZONES },
  // A Humvee, a pickup, a car: small arms hurt it a little, any explosive a lot.
  { id: "light-vehicle", scale: { gas: 0, bleed: 0 }, facing: { front: 0.3, side: 0.2, rear: 0.2, top: 0.1 }, chip: 0.15 },
  // A tank: a rifle only chips it; an RPG kills it from the side, the rear or above, and loses most against the front.
  { id: "tank", scale: { gas: 0, bleed: 0, fire: 0.2 }, facing: { front: 0.95, side: 0.75, rear: 0.55, top: 0.4 }, chip: 0.02 },
];

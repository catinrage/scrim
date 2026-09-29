/**
 * How bodies resist blows (docs/design/foundation.md §3.4, F2). A soldier's
 * kevlar takes half of every blow of a type body armour stops (floored, while
 * `Soldier.armour` lasts); a training dummy is a soldier without armour.
 * The hulls (for phase 8's vehicles; nothing uses them yet) resist by the
 * face a blow strikes: its armour class against the blow's penetration
 * (sim/damage/profiles.ts `throughArmour`). APPEND-ONLY: a new profile goes
 * at the end.
 */
import type { ResistanceProfile } from "../damage/types";
import { DAMAGE_TYPE_DEFS } from "./damage-types";

/** Share of an armour-taking blow a soldier's kevlar absorbs while it lasts. */
export const KEVLAR_ABSORB = 0.5;

export const PROFILE_DEFS: readonly ResistanceProfile[] = [
  // Kevlar takes the types whose definitions say body armour stops them: one list, the damage types'.
  { id: "soldier", armour: { absorb: KEVLAR_ABSORB, types: DAMAGE_TYPE_DEFS.filter((t) => t.armour).map((t) => t.id) } },
  { id: "dummy" },
  // A Humvee, a pickup, a car: small arms hurt it a little, any explosive a lot.
  { id: "light-vehicle", scale: { gas: 0, bleed: 0 }, facing: { front: 0.3, side: 0.2, rear: 0.2, top: 0.1 }, chip: 0.15 },
  // A tank: a rifle only chips it; an RPG kills it from the side, the rear or above, and loses most against the front.
  { id: "tank", scale: { gas: 0, bleed: 0, fire: 0.2 }, facing: { front: 0.95, side: 0.75, rear: 0.55, top: 0.4 }, chip: 0.02 },
];

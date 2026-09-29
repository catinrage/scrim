/**
 * How bodies resist blows (docs/design/foundation.md §3.4, F2). A soldier's
 * kevlar takes half of every blow of a type body armour stops (floored, while
 * `Soldier.armour` lasts: today's ARMOUR_ABSORB); a training dummy is a
 * soldier without armour. APPEND-ONLY: a new profile goes at the end.
 */
import type { ResistanceProfile } from "../damage/types";
import { DAMAGE_TYPE_DEFS } from "./damage-types";

/** Share of an armour-taking blow a soldier's kevlar absorbs while it lasts. */
export const KEVLAR_ABSORB = 0.5;

export const PROFILE_DEFS: readonly ResistanceProfile[] = [
  // Kevlar takes the types whose definitions say body armour stops them: one list, the damage types'.
  { id: "soldier", armour: { absorb: KEVLAR_ABSORB, types: DAMAGE_TYPE_DEFS.filter((t) => t.armour).map((t) => t.id) } },
  { id: "dummy" },
];

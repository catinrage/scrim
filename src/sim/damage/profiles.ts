/**
 * Resistance (docs/design/foundation.md §3.4, F2): what of a blow gets
 * through a body's profile (content: PROFILES) — the type's scale, then the
 * threshold. Worn armour's share comes after, in the target's own rule (a
 * soldier's kevlar: sim/damage/damage.ts), as `armourShare` says.
 *
 * Every profile today (soldier, dummy) has no scale and no threshold, so a
 * blow goes through untouched — the same object, the same numbers.
 */
import { PROFILES } from "../content";
import type { DamageInfo, DamageTypeId, ResistanceProfile } from "./types";

/** The profile of a soldier's body (P6b's actors will name one each). */
export const SOLDIER_PROFILE = "soldier";

/** A profile by id. */
export const profileOf = (id: string): ResistanceProfile => PROFILES.get(id);

/**
 * The blow as `profile` lets it through: scaled by its type (whole points),
 * then nothing if that is under the threshold. The same object when the
 * profile changes nothing.
 */
export function resist(profile: ResistanceProfile, info: DamageInfo): DamageInfo {
  let damage = info.damage;
  const scale = profile.scale?.[info.type];
  if (scale !== undefined) damage = Math.round(damage * scale);
  if (profile.threshold !== undefined && damage < profile.threshold) damage = 0;
  return damage === info.damage ? info : { ...info, damage };
}

/** Share of a blow of `type` the profile's worn armour takes while it lasts (0: none, or not of this type). */
export function armourShare(profile: ResistanceProfile, type: DamageTypeId): number {
  const armour = profile.armour;
  return armour && armour.types.includes(type) ? armour.absorb : 0;
}

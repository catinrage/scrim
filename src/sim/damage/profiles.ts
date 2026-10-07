/**
 * Resistance (docs/design/foundation.md §3.4, F2): what of a blow gets
 * through a body's profile (content: PROFILES) — the type's scale, then
 * facing armour against the blow's penetration (a hull: the face it strikes
 * from the body's heading), then the threshold. Worn armour's share comes
 * after, in the target's own rule (a soldier's kevlar: sim/damage/damage.ts),
 * as `armourShare` says.
 *
 * The soldier's and the dummy's profiles have no scale, no facing and no
 * threshold, so their blows go through untouched — the same object, the
 * same numbers.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { PROFILES } from "../content";
import type { DamageInfo, DamageTypeId, Face, HitZone, ResistanceProfile } from "./types";

/** Half the arc of the front and of the rear (rad): 45° either side; the sides take the rest. */
const QUARTER = Math.PI / 4;

/**
 * How sharply a blow short of an armour's class loses its force: the share
 * through is chip + (1 − chip) × (pen / armour)^ARMOUR_EDGE. Steep, so what
 * falls short loses most of itself (an RPG at 0.9 against a tank's front at
 * 0.95: 0.43 through) and what falls well short only chips.
 */
export const ARMOUR_EDGE = 16;

/** A profile by id. */
export const profileOf = (id: string): ResistanceProfile => PROFILES.get(id);

/**
 * Share of a blow that gets through facing armour of class `armour`: all of
 * it when the penetration beats the armour, else `chip` plus the rest by how
 * close it came (ARMOUR_EDGE): an RPG at 0.9 loses most against a tank's
 * front at 0.95; a rifle at 0.35 against it only chips.
 */
export function throughArmour(pen: number, armour: number, chip: number): number {
  if (pen >= armour) return 1;
  const k = pen / Math.max(armour, 1e-6);
  return chip + (1 - chip) * smath.pow(k, ARMOUR_EDGE);
}

/**
 * The face a blow travelling along `angle` strikes on a hull heading
 * `heading`: coming from within 45° of straight ahead, the front; from within
 * 45° of straight behind, the rear; else a side — or the top, from above.
 */
export function faceHit(angle: number, heading: number, fromAbove: boolean): Face {
  if (fromAbove) return "top";
  // The blow comes from the way it travels back along: from ahead of the hull when that is its heading.
  const off = Math.abs(angleDiff(heading, angle + Math.PI));
  if (off <= QUARTER + 1e-9) return "front";
  if (off >= Math.PI - QUARTER - 1e-9) return "rear";
  return "side";
}

/** The hit zone a round `offset` off the centre (a share of the radius) strikes on a profile with zones, if any. */
export function hitZone(profile: ResistanceProfile, offset: number | undefined): HitZone | null {
  const zones = profile.zones;
  if (!zones || offset === undefined) return null;
  for (const z of zones) if (offset <= z.within) return z;
  return zones[zones.length - 1] ?? null;
}

/**
 * The blow as `profile` lets it through, on a body heading `heading`: scaled
 * by its type, by the hit zone its offset strikes (and marked with it; under
 * a `helmet`, as the profile's armour says of one; the headshot's zone by `headshot` more), cut by the armour of the
 * face it strikes (whole points), then nothing if that is under the
 * threshold. The same object when the profile changes nothing.
 */
export function resist(profile: ResistanceProfile, info: DamageInfo, heading = 0, helmet = false, headshot = 1): DamageInfo {
  let damage = info.damage;
  const scale = profile.scale?.[info.type];
  if (scale !== undefined) damage = Math.round(damage * scale);
  const zone = hitZone(profile, info.offset);
  // (A helmet over armour that lasts: the zones its profile's armour names are scaled as that says — the centre's less.)
  // The zone that is the game's headshot scales by the match's rule over that (`headshot`: SimRules.centreHitScale).
  if (zone) damage = Math.round(damage * ((helmet ? profile.armour?.helmet?.[zone.id] : undefined) ?? zone.scale) * (zone.headshot ? headshot : 1));
  if (profile.facing) {
    const armour = profile.facing[faceHit(info.angle, heading, info.fromAbove)];
    damage = Math.round(damage * throughArmour(info.penetration, armour, profile.chip ?? 0));
  }
  if (profile.threshold !== undefined && damage < profile.threshold) damage = 0;
  if (zone) return { ...info, damage, zone: zone.id };
  return damage === info.damage ? info : { ...info, damage };
}

/** Share of a blow of `type` the profile's worn armour takes while it lasts (0: none, or not of this type). */
export function armourShare(profile: ResistanceProfile, type: DamageTypeId): number {
  const armour = profile.armour;
  return armour && armour.types.includes(type) ? armour.absorb : 0;
}

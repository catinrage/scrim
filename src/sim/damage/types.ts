/**
 * The damage model's shapes (docs/design/foundation.md §3.4, F2): a blow
 * (`DamageInfo`), the kinds of damage (`DamageTypeDef`, content registry
 * DAMAGE_TYPES) and how a body resists them (`ResistanceProfile`, PROFILES).
 * Definitions are plain data (src/sim/content); the code that applies them
 * is sim/damage/damage.ts and sim/damage/profiles.ts.
 */
import type { DamageTypeId, StatusId } from "../items/types";

export type { DamageTypeId, StatusId };

/**
 * One blow: the raw damage before resistance and armour, who and what dealt
 * it, where it landed and which way it travelled.
 */
export interface DamageInfo {
  /** The soldier credited (-1: the world). */
  attackerId: number;
  /**
   * What did it: an item ("carbine", "he"), later an entity definition ("humvee")
   * or what dosed a status — the kill feed's icon. Events and `lastHit` still
   * carry today's `DamageSource` (the client's icons are keyed by it) until the
   * looks take any id (P7a).
   */
  source: string;
  /** Raw amount, whole points, before resistance and armour. */
  damage: number;
  /** Direction the blow travelled (radians): a body falls along it. */
  angle: number;
  x: number;
  y: number;
  z: number;
  /** How far the blow travelled (m). */
  distance?: number;
  headshot?: boolean;
  // appended (foundation F2)
  /** Its kind (DAMAGE_TYPES): "bullet", "pellet", "explosive", "melee", "fire" … */
  type: DamageTypeId;
  /** 0..1 against facing armour classes: a pistol 0.1, a rifle 0.3–0.35, an RPG 0.9, an AP shell 1. */
  penetration: number;
  /** The entity that dealt it — a grenade, a rocket, a mine, a mount (-1: the attacker's own hands). */
  byId: number;
  /** From above: top armour (a mortar shell, a drone's grenade). */
  fromAbove: boolean;
}

/** A kind of damage (content: DAMAGE_TYPES). */
export interface DamageTypeDef {
  readonly id: DamageTypeId;
  /** Worn body armour (a soldier's kevlar) takes its share: bullets, pellets, blasts, blades; not fire, gas, bleeding. */
  readonly armour: boolean;
  /** The client sprays blood (the look reads it): not fire, gas, a laser or bleeding's own pulses. */
  readonly blood: boolean;
  /**
   * A status it doses on what it hurts (a blade's type: bleeding): `perDamage`
   * of the status per point dealt, with probability `chance` per blow.
   */
  readonly status?: { readonly id: StatusId; readonly perDamage: number; readonly chance: number };
}

/**
 * How a body resists blows (content: PROFILES), in order: the type's scale,
 * then the threshold, then worn armour's share (sim/damage/profiles.ts).
 */
export interface ResistanceProfile {
  /** "soldier", "dummy" (later "light-vehicle", "tank", "drone", "crate" …). */
  readonly id: string;
  /** Multiplier per damage type (absent: 1): a tank × 0 gas, a drone × 2 explosive. */
  readonly scale?: Readonly<Partial<Record<DamageTypeId, number>>>;
  /** Worn armour: it takes `absorb` of each blow of these types (floored) while it lasts (a soldier's kevlar, `Soldier.armour`). */
  readonly armour?: { readonly absorb: number; readonly types: readonly DamageTypeId[] };
  /** A blow smaller than this after scaling does nothing. */
  readonly threshold?: number;
}

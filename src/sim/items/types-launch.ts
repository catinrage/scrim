/**
 * What a launcher's round and a gun's round may carry besides the action's own numbers, in a file of their own
 * beside items/types.ts — which is long enough — and re-exported there: a mortar's scatter, a recoilless tube's
 * backblast, and the fuze of a round that meets what flies.
 */
import type { SmokePuffDef } from "../projectiles/types";

/** How far off its aim point a round may land, by the range (m): `base` + `perMetre` × the range. */
export interface DispersionDef {
  readonly base: number;
  readonly perMetre: number;
}

/**
 * A recoilless launcher's backblast (sim/items/backblast.ts): a cone of hot gas and dust blown out of the back of the
 * tube as it fires, hurting and shoving whoever stands in it — and thrown back at the shooter by a wall close behind.
 */
export interface BackblastDef {
  /** m it reaches behind the tube's rear end. */
  readonly length: number;
  /** Half-angle of its cone (rad). */
  readonly arc: number;
  /** Damage right at the tube's end, falling off to none at `length` (and toward the cone's edge). */
  readonly damage: number;
  // appended (Phase 5: the RPG makes the backblast real)
  /** m behind the soldier's centre the tube's rear end is, where the gas leaves (0 when absent). */
  readonly back?: number;
  /** m/s it shoves a body right at the tube's end, along the cone (falling off as the damage does; 0 when absent). */
  readonly push?: number;
  /**
   * A wall within `reach` m behind the tube's end throws the blast back at the shooter: `damage` and `push` (m/s,
   * forward) with the wall touching the end, falling off to none at `reach`.
   */
  readonly reflect?: { readonly reach: number; readonly damage: number; readonly push: number };
  /** Its bang: `deafened` at this dose on whoever it reaches (× how hard it reaches them; none when absent). */
  readonly deafen?: number;
  // appended (a rocket's smoke: sim/projectiles/trail.ts)
  /**
   * The cloud of smoke it leaves behind the tube — smoke in the sim, as a smoke grenade's: a puff `at` m behind the
   * tube's end along its axis, short of a wall it meets there. None when absent.
   */
  readonly smoke?: SmokePuffDef & { readonly at: number };
}

/**
 * A gun whose rounds meet what flies (`HitscanAction.flak`; sim/projectiles/intercept.ts): a projectile in the air
 * that is not its own side's and whose definition says what a round does to it (`ProjectileDef.intercept`), struck
 * when a round passes within `pad` m of it — a proximity fuze. One of its rounds that strikes nothing and ends in
 * the air is spent there: no impact on the ground under it.
 */
export interface FlakDef {
  readonly pad: number;
}

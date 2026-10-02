/**
 * Weight (docs/design/foundation.md §3.5 "Weight"): what a soldier carries
 * slows it. Every item has a weight (`ItemDef.weight`, kg; a stack weighs
 * as many as it holds); the first LOAD.allowance kilograms cost nothing —
 * today's loadouts weigh 5.7–6.9 kg, so their speed is exactly what it was —
 * and every kilogram over it takes LOAD.perKg of the run speed away, down to
 * LOAD.min at most:
 *
 *   top speed = the held item's run speed × load(s) × the statuses' speed × (walking ? ½ : 1)
 *
 * An M134 (18 kg) with a sidearm, a knife and three grenades (20.4 kg) runs
 * at 0.69 of its run speed. The spread's moving penalty stays relative to the
 * item's own run speed (sim/items/spread.ts): a heavy load makes a soldier
 * slower, not clumsier.
 */
import { ITEMS } from "../content";
import type { Carrying, CountedItem } from "./inventory";

export const LOAD = {
  /** Kilograms carried at no cost to speed: more than any of today's loadouts. */
  allowance: 8,
  /** Share of the run speed each kilogram over the allowance takes. */
  perKg: 0.025,
  /** The slowest a load makes a soldier: this share of its run speed. */
  min: 0.6,
} as const;

/** Kilograms a soldier carries: every item's weight, a stack's times how many are left in it. */
export function carriedWeight(s: Carrying<CountedItem>): number {
  let kg = 0;
  for (const it of s.items) kg += ITEMS.get(it.def).weight * it.count;
  return kg;
}

/** The share of its run speed a soldier's load leaves it: exactly 1 within the allowance, down to LOAD.min. */
export function load(s: Carrying<CountedItem>): number {
  const over = carriedWeight(s) - LOAD.allowance;
  return over <= 0 ? 1 : Math.max(LOAD.min, 1 - LOAD.perKg * over);
}

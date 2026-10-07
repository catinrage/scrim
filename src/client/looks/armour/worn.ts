/**
 * What a body wears of body armour, as drawn: the look (its item look's `armour`) of the piece in its armour's slot
 * (sim/armour/worn.ts `armourItemOf`). Null: it wears none, or its piece has no look of a body's.
 */
import { armourItemOf } from "../../../sim/armour/worn";
import type { KnownSoldier } from "../../../sim/known";
import { lookOf } from "..";
import type { ArmourLook } from "./types";

export function wornArmour(s: Readonly<Pick<KnownSoldier, "items">>): ArmourLook | null {
  const it = armourItemOf(s);
  return (it && lookOf(it.def)?.armour) || null;
}

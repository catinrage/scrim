/**
 * What a soldier's hands and back show as its rig draws them (the soldiers system's: client/systems/soldiers.ts): the
 * item in its hands, a switch's item, and what it wears on its back for an item it carries.
 */
import { ITEMS } from "../../sim/content";
import type { SimRead } from "../../sim/context";
import { wielded } from "../../sim/items/inventory";
import { boundOut, boundThrow } from "../../sim/items/throw";
import type { ItemId } from "../../sim/items/types";
import type { KnownSoldier } from "../../sim/known";
import { lookOf } from "../looks";
import { modelRow } from "../looks/models";

/**
 * The item in a soldier's hands as the rig draws it: one with a look (an item without one is drawn as empty hands) —
 * with a riot shield in hand, the pistol held with it (the shield is the shields system's, on the off arm). One bound
 * to what it threw (sim/items/throw.ts: a rift dagger out there) is not in the hand until that is gone.
 */
export function inHands(sim: Pick<SimRead, "world">, s: KnownSoldier): ItemId | null {
  const it = wielded(s);
  if (!it || !lookOf(it.def)) return null;
  const bound = boundThrow(ITEMS.get(it.def));
  return bound && boundOut(sim, s.id, bound) ? null : it.def;
}

/** A switch's item as the rig draws it: a shield's, the pistol held with it (null: the shield alone, empty hands). */
export function drawnFor(sim: Pick<SimRead, "world">, s: KnownSoldier | undefined, id: ItemId): ItemId | null {
  return ITEMS.find(id)?.shield ? (s ? inHands(sim, s) : null) : id;
}

/** The atlas row of what a soldier wears on its back for an item it carries (a minigun's ammo pack; 0: nothing). */
export function wornRow(s: KnownSoldier): number {
  for (const it of s.items) {
    const pack = lookOf(it.def)?.pack;
    if (pack) return modelRow(pack);
  }
  return 0;
}

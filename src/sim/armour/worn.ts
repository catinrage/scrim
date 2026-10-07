/**
 * The body armour a soldier wears (sim/armour/types.ts): the piece in its armour's slot — the one item it carries
 * whose definition has an `armour` (the category holds one). Anything that wears nothing (an entity, a soldier
 * without a piece) has none, and every rule that asks gets exactly what it had before armour was.
 *
 * Pure questions of what is carried: a sim's soldier and what a client knows of one alike.
 */
import { CATEGORIES, ITEMS } from "../content";
import { ARMOUR_CATEGORY } from "../content/armour";
import type { ItemLike } from "../items/inventory";
import type { ArmourDef } from "./types";

/** What may wear armour: a soldier's items (an entity has none). */
interface Wearer {
  readonly items?: readonly ItemLike[];
}

/** The armour's slot's place among the categories (items are kept in their categories' order). */
let slotIndex = -1;
const armourSlot = (): number => (slotIndex >= 0 ? slotIndex : (slotIndex = CATEGORIES.get(ARMOUR_CATEGORY).index));

/** The piece `bearer` wears (its instance), or null. */
export function armourItemOf<I extends ItemLike>(bearer: { readonly items?: readonly I[] }): I | null {
  const items = bearer.items;
  if (!items) return null;
  // (Items are kept by category, the armour's slot after the rest: looked for from the end, and no further back than
  // the first item of a category before it — most soldiers wear none, and are asked often.)
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    const def = ITEMS.find(it.def);
    if (!def) continue;
    if (def.armour) return it;
    if (CATEGORIES.get(def.category).index < armourSlot()) return null;
  }
  return null;
}

/** What the piece `bearer` wears does (null: it wears none). */
export function armourOf(bearer: object): ArmourDef | null {
  const it = armourItemOf(bearer as Wearer);
  return it ? (ITEMS.get(it.def).armour ?? null) : null;
}

/** The share of a push or a shove its armour lets reach `bearer` (the bomb suit's `push`: a half; 1 with none). */
export const pushShare = (bearer: object): number => armourOf(bearer)?.push ?? 1;

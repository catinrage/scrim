/** Inventory space shared by ordinary pickups, automatic collection, grants, the HUD and scene setup. */
import { CATEGORIES, ITEMS } from "../content";
import { inCategory, onBelt, type Carrying, type CountedItem, type ItemInstance } from "./inventory";
import type { ItemId } from "./types";

/** More of a stack that fits (Infinity for an independent item). A full stack leaves its surplus on the ground. */
export function stackRoom(s: Carrying<CountedItem>, it: Pick<ItemInstance, "def">): number {
  const def = ITEMS.get(it.def);
  if (!onBelt(it.def)) return Infinity;
  const same = s.items.find(x => x.def === it.def);
  return same ? Math.max(0, def.stack - same.count) : Infinity;
}

/** What accepting an item replaces. Null means it fits without letting go of anything. */
export function letGoFor<I extends CountedItem>(s: Carrying<I> & { readonly picks: readonly number[] }, id: ItemId): I | null {
  const def = ITEMS.get(id), category = CATEGORIES.get(def.category);
  const there = inCategory(s, category.index);
  const same = there.find(it => it.def === id);
  if (same) return onBelt(id) ? null : same;
  const slot = def.worn?.slot;
  const worn = slot === undefined ? undefined : there.find(it => ITEMS.get(it.def).worn?.slot === slot);
  if (worn) return worn;
  const tag = category.reserveTag;
  const reserved = tag !== undefined && def.tags.includes(tag);
  const pool = tag === undefined ? there : there.filter(it => ITEMS.get(it.def).tags.includes(tag) === reserved);
  const limit = reserved ? 1 : category.capacity;
  if (limit === 0 || pool.length < limit) return null;
  return pool.find(it => it.uid === s.picks[category.index]) ?? pool[0]!;
}

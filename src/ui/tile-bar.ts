/**
 * The tile bar's model (pure, tested): bottom right, under the weapon line, a tile for each thing the soldier carries
 * that a number key raises — the guns, the blade, each kind on a belt, the gear — grouped under the key of its
 * category (the strip's keys: format.ts `stripOf`). A tile is its icon and a small count; the one in hand is lit and
 * opens to its full name (ui/tile-bar-view.ts).
 */
import { lookOf, type IconId } from "../client/looks";
import { ITEMS } from "../sim/content";
import { carried, categoryAt, inCategory } from "../sim/items/inventory";
import type { SimRules } from "../sim/state";
import type { OwnSoldier } from "../sim/known";

/** A thing carried, as its tile shows it. */
export interface BarTile {
  /** The category it is under (its key's: `StripKey.index`). */
  slot: number;
  /** The item's uid (a tile is kept by it). */
  uid: number;
  /** The item's id. */
  kind: string;
  /** Its full name ("Whisper Stone"): the tile in hand opens to it. */
  name: string;
  /** Its icon (its look's; null: an item without a look). */
  glyph: IconId | null;
  /** A gun's magazine, a belt kind's stack (Infinity with infinite ammo); null: nothing to count (a blade, a tool). */
  count: number | null;
  /** In hand. */
  selected: boolean;
}

/** The tiles of the categories `slots` (the strip's, in its order), each category's things in the order carried (none for a stack used up). */
export function barOf(s: OwnSoldier, rules: SimRules, slots: readonly number[]): BarTile[] {
  const out: BarTile[] = [];
  for (const index of slots) {
    const c = categoryAt(index);
    if (!c) continue;
    for (const it of inCategory(s, index)) {
      // A stack used up has no tile — but for one that still sets off what it threw (a satchel's detonator).
      if (!carried(it, rules)) continue;
      const def = ITEMS.get(it.def);
      const stack = c.cycles && c.stacked !== false;
      out.push({
        slot: index,
        uid: it.uid,
        kind: it.def,
        name: def.name,
        glyph: lookOf(it.def)?.icon ?? null,
        count: def.ammo ? it.mag : stack ? (rules.infiniteAmmo ? Infinity : it.count) : null,
        selected: it.uid === s.hand,
      });
    }
  }
  return out;
}

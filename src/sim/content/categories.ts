/**
 * The inventory's categories (docs/design/foundation.md §3.5 "Categories and
 * keys"). The index is `Command.slot` and the HUD's order: 0–3 are today's
 * slots, so keys 1–4 and every scenario that presses them mean what they
 * mean now. APPEND-ONLY: a category's index never changes.
 */
import type { CategoryDef } from "../items/types";

export const CATEGORY_DEFS: readonly CategoryDef[] = [
  { id: "primary", index: 0, key: "1", capacity: 1, cycles: false, worn: false },
  { id: "secondary", index: 1, key: "2", capacity: 1, cycles: false, worn: false },
  { id: "melee", index: 2, key: "3", capacity: 1, cycles: false, worn: false },
  { id: "grenade", index: 3, key: "4", capacity: 6, cycles: true, worn: false },
  { id: "heavy", index: 4, key: "5", capacity: 1, cycles: false, worn: false },
  { id: "deployable", index: 5, key: "6", capacity: 4, cycles: true, worn: false },
  { id: "consumable", index: 6, key: "7", capacity: 3, cycles: true, worn: false },
  // (Four: one for each worn slot — the flashlight's shoulder came fourth.)
  { id: "equipment", index: 7, key: "", capacity: 4, cycles: false, worn: true },
  // appended (Strike's bomb): its own slot, on the next key
  { id: "bomb", index: 8, key: "8", capacity: 1, cycles: false, worn: false },
  // appended (body armour: content/armour.ts): its own slot, worn — one piece at a time (a second takes the first one's place)
  { id: "armour", index: 9, key: "", capacity: 1, cycles: false, worn: true },
];

/**
 * Heist's content (docs/plan M14; the rules are sim/heist/, the mode
 * sim/teams/mode-heist.ts): what a thief and a guard carry, as data.
 *
 * - **The tools** are equipment that is carried, never raised and never worn:
 *   what they are for is their tags, which the things they work on ask for
 *   (a carried item's `tags`, sim/heist/tools.ts `toolOf`) — a `lockpick`
 *   picks a lock over a held E (a safe's, a locked door's), `keys` open a
 *   locked door at once. Code names a tag, never an item.
 *
 * APPEND-ONLY, like every content list.
 */
import type { ItemDef } from "../items/types";

/** A thief's picks: a hook and a tension wrench in a roll. E held on a lock works it (its tag is what the lock asks for). */
export const LOCKPICK: ItemDef = {
  id: "lockpick",
  name: "Lockpick",
  category: "equipment",
  tags: ["tool", "lockpick"],
  weight: 0.1,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
};

/** A guard's ring of keys: a locked door opens to it at once. */
export const KEYS: ItemDef = {
  id: "keys",
  name: "Keys",
  category: "equipment",
  tags: ["tool", "keys"],
  weight: 0.15,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
};

/** Heist's items, in the registry's order. */
export const HEIST_ITEMS: readonly ItemDef[] = [LOCKPICK, KEYS];

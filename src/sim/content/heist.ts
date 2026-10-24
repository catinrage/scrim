/**
 * Heist's content (docs/plan M14; the rules are sim/heist/, the mode
 * sim/teams/mode-heist.ts): what a thief and a guard carry, as data.
 *
 * - **The tools** are equipment that is carried, never raised and never worn:
 *   what they are for is their tags, which the things they work on ask for
 *   (a carried item's `tags`, sim/doors/door.ts `carried`) — a `lockpick`
 *   picks a lock over a held E (a safe's, a locked door's), `keys` open a
 *   locked door at once. Code names a tag, never an item.
 * - **The cuffs** are a tool with an action of their own (`restrain`, sim/items/restrain.ts): E held on a stunned
 *   enemy leaves him `cuffed` — held for good. Unlike the picks and the keys they are held in the hand too (the kit
 *   pouch, key 7, as the binoculars are), so a soldier given them anywhere — the sandbox's Give panel — has them in
 *   hand, and Fire held does what E does.
 * - **The safe** (SAFES; the `safe` entity kind, sim/heist/safe.ts): its lock gives to a held E with the tool it asks
 *   for, and what it holds lies in its open mouth.
 * - **The loot** (LOOTS; the `loot` entity kind, sim/heist/loot.ts): a bag, heavy with what was in the safe. Whoever
 *   carries it is `laden` (content/statuses.ts: slower) and, running, is heard further than a step is.
 *
 * APPEND-ONLY, like every content list.
 */
import type { StatusDef } from "../damage/types";
import type { LootDef, SafeDef } from "../heist/types";
import type { LoadoutEntry } from "../items/inventory";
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
  droppable: "hand",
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
  droppable: "hand",
  aim: "chest",
};

/**
 * A guard's handcuffs: E held two seconds within 1.3 m of an enemy a taser has stunned — standing over him, unhurt —
 * and he is `cuffed` (content/statuses.ts): held where he kneels until a friend of his takes them off (keys, a lockpick:
 * sim/heist/cuffs.ts). In hand, they go on one on his feet too, from behind him (sim/items/restrain.ts). In the kit pouch (key 7):
 * they were filed with the worn equipment, which no key raises, so outside a guard's kit nobody could hold them; in
 * hand, Fire held does what E does.
 */
export const CUFFS: ItemDef = {
  id: "cuffs",
  name: "Handcuffs",
  category: "consumable",
  tags: ["tool", "cuffs"],
  weight: 0.3,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  fire: {
    kind: "restrain",
    time: 2,
    reach: 1.3,
    needs: "stunned",
    status: "cuffed",
    breaks: { speed: 0.9, hurt: true },
    // In hand, on one on his feet: from within 60° of straight behind him; he steps 0.3 m off, or turns 45°, it is lost.
    behind: { arc: Math.PI / 3, move: 0.3, turn: Math.PI / 4 },
    // A friend takes them off: keys in a second, a lockpick in four; with neither, not at all.
    free: [
      { tag: "keys", time: 1 },
      { tag: "lockpick", time: 4 },
    ],
  },
};

/** Heist's items, in the registry's order. */
export const HEIST_ITEMS: readonly ItemDef[] = [LOCKPICK, KEYS, CUFFS];

/**
 * The loot bag: its carrier runs at 72 % of its speed (the `laden` status) and, running, is heard 14.4 m off (a step
 * alone 9 m: 1.6 times as far) every 1.2 s — a ring of noise at a time on the HUD, not one at every step —, and cuffs
 * make it let go. One bag, one point.
 */
export const LOOT_BAG: LootDef = { id: "loot-bag", name: "Loot", burden: "laden", noise: 14.4, noiseGap: 1.2, dropsOn: ["cuffed"], value: 1, money: 20000 };

/**
 * Appended (Heist: loot all over the depot, the owner 2026-10-24 — the mode places them where the map's `loot`
 * placements say): a petty-cash box, light and quiet ($2,500, `laden-light`: 90 % speed); a jeweller's case, the same
 * but worth more ($6,000); a crate of gold, heavy and loud ($12,000, `laden-heavy`: 55 % speed, heard 18 m off running).
 */
export const CASH_BOX: LootDef = { id: "cash-box", name: "Cash box", burden: "laden-light", noise: 0, noiseGap: 1.2, dropsOn: ["cuffed"], value: 1, money: 2500 };
export const JEWEL_CASE: LootDef = { id: "jewel-case", name: "Jewel case", burden: "laden-light", noise: 0, noiseGap: 1.2, dropsOn: ["cuffed"], value: 1, money: 6000 };
export const GOLD_CRATE: LootDef = { id: "gold-crate", name: "Gold crate", burden: "laden-heavy", noise: 18, noiseGap: 0.9, dropsOn: ["cuffed"], value: 1, money: 12000 };

/** Every kind of loot, in the registry's order. */
export const LOOT_DEFS: readonly LootDef[] = [LOOT_BAG, CASH_BOX, JEWEL_CASE, GOLD_CRATE];

/** What the lighter and the heavier loot weigh on their carrier: 90 % speed, and 55 % (the safe's bag, `laden`: 72 %). */
export const LOOT_BURDENS: readonly StatusDef[] = [
  { id: "laden-light", stack: "refresh", maxAmount: 1, hold: 1, decay: 0, mods: { speed: 0.9 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  { id: "laden-heavy", stack: "refresh", maxAmount: 1, hold: 1, decay: 0, mods: { speed: 0.55 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
];

/**
 * The safe: a floor safe a soldier walks round (0.48 m), its lock eight seconds' work for a lockpick; open, it gives up
 * one bag of loot, and the clunk of its bolts is heard 7 m off.
 */
export const SAFE: SafeDef = { id: "safe", name: "Safe", time: 8, tool: "lockpick", radius: 0.48, loot: "loot-bag", noise: 7 };

/** Every safe, in the registry's order. */
export const SAFE_DEFS: readonly SafeDef[] = [SAFE];

/**
 * What each side of a heist carries (its mode's loadouts, sim/teams/mode-heist.ts), and everyone a flashlight on the
 * shoulder (F) — a guard's the stronger duty flashlight, its beam for the thieves to read: a thief no weapon — his lockpick, one smoke grenade and three noise makers (content/noise.ts: thrown, each
 * pulls the guards to where it lands), and his sap for a takedown from behind (content/sap.ts) —, a guard his taser, his keys and his cuffs.
 */
export const HEIST_KITS: { readonly thieves: readonly LoadoutEntry[]; readonly guards: readonly LoadoutEntry[] } = {
  thieves: [{ item: "lockpick" }, { item: "smoke", count: 1 }, { item: "noise-maker", count: 3 }, { item: "flashlight" }, { item: "sap" }],
  guards: [{ item: "taser" }, { item: "keys" }, { item: "cuffs" }, { item: "duty-flashlight" }],
};

/**
 * The content registries (docs/design/foundation.md §3.2): every definition
 * the game knows, filled here in one fixed order whatever imports this first,
 * deep-frozen, and hashed in that order (`contentHash`: what a server and a
 * client compare before they play). Content is plain data; the behaviour a
 * definition's `kind` names is code (sim/items/behaviours.ts).
 *
 * Tests may add definitions of their own under ids starting with "test-"
 * (TEST_PREFIX): they stay out of the content hash.
 *
 * APPEND-ONLY: a new registry goes at the end of CONTENT_REGISTRIES, a new
 * definition at the end of its list.
 */
import type { AmmoDef, CategoryDef, ItemDef } from "../items/types";
import { contentHash as hashOf, Registry } from "../registry";
import { AMMO_DEFS } from "./ammo";
import { CATEGORY_DEFS } from "./categories";
import { LEGACY_ITEMS } from "./items-legacy";

/** Inventory categories: `Command.slot` is a category's index. */
export const CATEGORIES = new Registry<CategoryDef>("category").add(...CATEGORY_DEFS);
/** Kinds of round. */
export const AMMO = new Registry<AmmoDef>("ammo").add(...AMMO_DEFS);
/** Everything a soldier can carry. */
export const ITEMS = new Registry<ItemDef>("item").add(...LEGACY_ITEMS);

/** Every content registry, in the order they are filled and hashed. */
export const CONTENT_REGISTRIES = [CATEGORIES, AMMO, ITEMS] as const;

/** The hash of every definition (test-only ones left out). */
export const contentHash = (): number => hashOf(CONTENT_REGISTRIES);

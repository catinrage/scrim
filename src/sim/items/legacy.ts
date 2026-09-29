/**
 * Bridges from the item definitions to the closed unions today's events and
 * state still use (sim/types.ts `WeaponId`, `GrenadeKind`, `Slot`), checked,
 * not only cast. `weaponId` passes today's eight items (content/
 * items-legacy.ts, whose ids tests/sim-items-content.test.ts holds to the
 * `WeaponId` union) and test-only ones (`test-…`, which never reach the
 * client), `grenadeKind` today's three grenades, and both throw for anything
 * else: a new item must not flow into events under an id the client does not
 * know. `slotOf` says null for a category today's slots do not have. The
 * foundation widens those fields — the inventory (P3b), grenades as
 * projectiles (P4), events' `weapon` and `kind` as ItemId once the client
 * reads its looks by id (P7a) — and this file goes.
 */
import { CATEGORIES } from "../content";
import { LEGACY_ITEMS } from "../content/items-legacy";
import { TEST_PREFIX } from "../registry";
import { GRENADE_KINDS, SLOT_COUNT, type GrenadeKind, type Slot, type WeaponId } from "../types";
import type { ItemDef, ProjectileId } from "./types";

const TODAY: ReadonlySet<string> = new Set(LEGACY_ITEMS.map((d) => d.id));

/** The id events and slots carry for an item. */
export function weaponId(def: ItemDef): WeaponId {
  if (!TODAY.has(def.id) && !def.id.startsWith(TEST_PREFIX)) throw new Error(`"${def.id}" is not one of today's weapons: events still carry a WeaponId (sim/items/legacy.ts)`);
  return def.id as WeaponId;
}

/** A thrown projectile as today's grenades name it (the projectile entity's `def`; sim/grenades.ts `FUSE`). */
export function grenadeKind(projectile: ProjectileId): GrenadeKind {
  if (!(GRENADE_KINDS as readonly string[]).includes(projectile)) throw new Error(`"${projectile}" is not one of today's grenades (sim/items/legacy.ts; P4 brings projectiles)`);
  return projectile as GrenadeKind;
}

/** The slot an item goes in — its category's index — or null for a category today's four slots do not have. */
export function slotOf(def: ItemDef): Slot | null {
  const index = CATEGORIES.get(def.category).index;
  return index < SLOT_COUNT ? (index as Slot) : null;
}

/**
 * Bridges from the item definitions to the closed unions today's events and
 * state still use (sim/types.ts `WeaponId`, `GrenadeKind`, `Slot`): every
 * item registered today is one of them (tests/sim-items-content.test.ts).
 * The foundation widens those fields — the inventory (P3b), grenades as
 * projectiles (P4), events' `weapon` and `kind` as ItemId once the client
 * reads its looks by id (P7a) — and this file goes.
 */
import { CATEGORIES } from "../content";
import type { GrenadeKind, Slot, WeaponId } from "../types";
import type { ItemDef, ProjectileId } from "./types";

/** The id events and slots carry for an item. */
export const weaponId = (def: ItemDef): WeaponId => def.id as WeaponId;

/** A thrown projectile as today's grenades name it (state.ts `Grenade.kind`; sim/grenades.ts `FUSE`). */
export const grenadeKind = (projectile: ProjectileId): GrenadeKind => projectile as GrenadeKind;

/** The slot an item goes in: its category's index. */
export const slotOf = (def: ItemDef): Slot => CATEGORIES.get(def.category).index as Slot;

/**
 * Bridges from item definitions to the closed unions today's events still
 * carry (sim/types.ts `WeaponId`, `GrenadeKind`), checked, not only cast.
 * `weaponId` passes today's eight items (content/items-legacy.ts, whose ids
 * tests/sim-items-content.test.ts holds to the `WeaponId` union) and
 * test-only ones (`test-…`, which never reach the client), `grenadeItem` a
 * grenade item's id the same way, `grenadeKind` today's three thrown
 * projectiles; all three throw for anything else: a new item must not flow
 * into events under an id the client does not know. The inventory (P3b) no
 * longer needs them — slots are categories, pickups carry item instances —;
 * the client's tables keyed by WeaponId read what is in hand through
 * `heldWeapon` / `heldThrow`. Events' `weapon` and `kind` widen to ItemId
 * once the client reads its looks by id (P7a), grenades become projectiles
 * with P4, and this file goes.
 */
import { CATEGORIES, ITEMS } from "../content";
import { LEGACY_ITEMS } from "../content/items-legacy";
import { TEST_PREFIX } from "../registry";
import type { Soldier } from "../state";
import { GRENADE_KINDS, type GrenadeKind, type WeaponId } from "../types";
import { held, heldDef, pickOf, type Carrier } from "./inventory";
import type { ItemDef, ItemId, ProjectileId } from "./types";

const TODAY: ReadonlySet<string> = new Set(LEGACY_ITEMS.map((d) => d.id));
const today = (id: string): boolean => TODAY.has(id) || id.startsWith(TEST_PREFIX);

/** The id events carry for an item. */
export function weaponId(def: ItemDef): WeaponId {
  if (!today(def.id)) throw new Error(`"${def.id}" is not one of today's weapons: events still carry a WeaponId (sim/items/legacy.ts)`);
  return def.id as WeaponId;
}

/** A grenade on the belt as events name it (`pin`, `throw`: today's `kind`). */
export function grenadeItem(id: ItemId): GrenadeKind {
  if (!(GRENADE_KINDS as readonly string[]).includes(id) && !id.startsWith(TEST_PREFIX)) throw new Error(`"${id}" is not one of today's grenades: events still carry a GrenadeKind (sim/items/legacy.ts)`);
  return id as GrenadeKind;
}

/** A thrown projectile as today's grenades name it (the projectile entity's `def`; sim/projectiles/projectile.ts `FUSE`). */
export function grenadeKind(projectile: ProjectileId): GrenadeKind {
  if (!(GRENADE_KINDS as readonly string[]).includes(projectile)) throw new Error(`"${projectile}" is not one of today's grenades (sim/items/legacy.ts; P4 brings projectiles)`);
  return projectile as GrenadeKind;
}

/** Today's weapon an item id names, for the client's tables keyed by WeaponId (null: not one of today's eight). */
export const legacyWeapon = (id: ItemId): WeaponId | null => (TODAY.has(id) ? (id as WeaponId) : null);

/** What is in hand as those tables know it (null: nothing, or an item they do not — a test's). */
export function heldWeapon(s: Carrier): WeaponId | null {
  const it = held(s);
  return it ? legacyWeapon(it.def) : null;
}

/** The grenade a throw in hand sends flying, as today's grenades are named — what `throwArc` predicts (null: no throw in hand). */
export function heldThrow(s: Carrier): GrenadeKind | null {
  const fire = heldDef(s).fire;
  return fire?.kind === "throw" ? grenadeKind(fire.projectile) : null;
}

/** The grenade a throw would send flying: the one in hand, else a belt's selected throw (null: none carried). */
export function readyThrow(s: Soldier): GrenadeKind | null {
  const inHand = heldThrow(s);
  if (inHand) return inHand;
  for (const c of CATEGORIES.all) {
    const fire = c.cycles ? ITEMS.find(pickOf(s, c.index, { infiniteAmmo: true })?.def ?? "")?.fire : undefined;
    if (fire?.kind === "throw") return grenadeKind(fire.projectile);
  }
  return null;
}

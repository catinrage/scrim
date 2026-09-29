/**
 * The item looks' registries (docs/design/foundation.md §3.10; P7a): ICONS and
 * ITEM_LOOKS, filled here in one fixed order whatever imports this first,
 * deep-frozen (sim/registry.ts), and the lookups every system uses — by an
 * item's id, as events and the inventory name it. An item without a look (a
 * test's bare item) is shown as nothing of its own: no flash, no sound, no
 * icon, empty hands.
 *
 * APPEND ONLY: a new look at the end of its family's list, a new family at
 * the end of ITEM_LOOKS. Tests may add looks under ids starting with "test-".
 */
import { Registry } from "../../sim/registry";
import type { WeaponGeometry } from "../rig/holds";
import { LEGACY_ANCHORS, LEGACY_KINDS } from "./anchors-legacy";
import { FIRE_STYLES, type FireStyle } from "./fire-styles";
import { ICON_DEFS, WORLD_ICON } from "./icons";
import { LEGACY_LOOKS } from "./item-looks-legacy";
import type { IconDef, IconId, ItemLook, ModelId } from "./types";

export const ICONS = new Registry<IconDef>("icon").add(...ICON_DEFS);
export const ITEM_LOOKS = new Registry<ItemLook>("item look").add(...LEGACY_LOOKS);

/** The look of item `item` (undefined: none, or no item). */
export const lookOf = (item: string | null | undefined): ItemLook | undefined => (item ? ITEM_LOOKS.find(item) : undefined);

/** The style of an item's Fire (undefined: it has no look). */
export const fireStyleOf = (item: string | null | undefined): FireStyle | undefined => {
  const look = lookOf(item);
  return look ? FIRE_STYLES[look.fire] : undefined;
};

/** Do its rounds fly as pellets (a shotgun's)? */
export const firesPellets = (item: string | null | undefined): boolean => fireStyleOf(item)?.pellets ?? false;

/** What its blows sound like on bodies and walls (none: a blast's own boom, the world, an item with no look). */
export const strikeOf = (item: string | null | undefined): FireStyle["strike"] => fireStyleOf(item)?.strike ?? "none";

/** The icon of what dealt a blow or is in hand: its look's, or the world's for anything without one ("world" itself). */
export function iconOf(source: string): IconId {
  const icon = lookOf(source)?.icon;
  return icon !== undefined && ICONS.find(icon) ? icon : WORLD_ICON;
}

/** Models' anchors by model id (P7b: the model atlas's own). */
const ANCHORS: Readonly<Record<ModelId, WeaponGeometry | undefined>> = LEGACY_ANCHORS;
/** Weapon shader kinds by model id. */
const KINDS: Readonly<Record<ModelId, number | undefined>> = LEGACY_KINDS;

/** A model's anchors: the rig's grips and the effects' muzzle, port and magazine well (undefined: a model without them). */
export const anchorsOf = (model: ModelId): WeaponGeometry | undefined => ANCHORS[model];

/** The anchors of the model item `item` is drawn with (undefined: no look, or its model has none). */
export function itemAnchors(item: string | null | undefined): WeaponGeometry | undefined {
  const look = lookOf(item);
  return look ? anchorsOf(look.model) : undefined;
}

/** Which of the weapon shader's hand-written looks draws item `item` (0: none; P7b's atlas rows take over). */
export function weaponKindOf(item: string | null | undefined): number {
  const look = lookOf(item);
  return (look && KINDS[look.model]) ?? 0;
}

/**
 * The item whose anchors stand in for a soldier's hands when nothing with a
 * look is in them (where its flashlight shines from, a muzzle asked of empty
 * hands): the Carbine's, as ever.
 */
export const FALLBACK_ITEM = "carbine";

/** What a smoke cloud's canister is drawn as when nothing said what was thrown (a cloud a test or a scenario put down): the smoke grenade. */
export const CLOUD_CANISTER = "smoke";

export { FIRE_STYLES, type FireStyle } from "./fire-styles";
export { WORLD_ICON } from "./icons";
export type * from "./types";

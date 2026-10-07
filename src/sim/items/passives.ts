/**
 * What worn equipment does while it is on (`WornDef.passive`, foundation
 * P3c): the checks the damage model makes when a status is dosed
 * (sim/damage/status.ts `applyStatus`).
 *
 * - `immune`: the tags it lends; a status whose `blockedBy` names one does not
 *   take at all (a gas mask lends "gas-mask": `gassed` names it).
 * - `doses`: scales the doses of the statuses it names (night vision:
 *   `blinded` × 1.6), multiplied together over everything worn on.
 *
 * (`battery` is sim/items/carry.ts's; the riot shield is held, not worn:
 * its plate is `ItemDef.shield`, sim/melee/.) Only a soldier wears anything:
 * any other bearer is unaffected.
 */
import { ITEMS } from "../content";
import { armourOf } from "../armour/worn";
import type { StatusDef } from "../damage/types";
import type { ItemInstance } from "./inventory";
import type { Passive, StatusId } from "./types";

/** What a status bearer may wear: a soldier's items (an entity has none). */
interface Wearer {
  readonly items?: readonly ItemInstance[];
}

/** The passive of `it` when it is worn equipment switched on (null otherwise). */
function passiveOn(it: ItemInstance): Passive | null {
  return it.on ? (ITEMS.get(it.def).worn?.passive ?? null) : null;
}

/** What `bearer` carries, if it is one that wears things (a soldier). */
const itemsOf = (bearer: object): readonly ItemInstance[] | undefined => (bearer as Wearer).items;

/** Something `bearer` wears on keeps status `def` off it (a gas mask and `gassed`). */
export function statusBlocked(bearer: object, def: StatusDef): boolean {
  const items = itemsOf(bearer);
  if (def.blockedBy.length === 0 || !items) return false;
  for (const it of items) {
    const p = passiveOn(it);
    if (p?.immune?.some((tag) => def.blockedBy.includes(tag))) return true;
  }
  return false;
}

/**
 * The factor on a dose of status `id` from what `bearer` wears on — and its body armour (its `doses`: the bomb suit's
 * flash and bang halved) — exactly 1 with nothing that scales it.
 */
export function doseScale(bearer: object, id: StatusId): number {
  let k = 1;
  for (const it of itemsOf(bearer) ?? []) {
    const f = passiveOn(it)?.doses?.[id];
    if (f !== undefined) k *= f;
  }
  const worn = armourOf(bearer)?.doses?.[id];
  return worn === undefined ? k : k * worn;
}

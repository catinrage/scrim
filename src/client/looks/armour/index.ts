/**
 * The armours' looks (client/looks/armour/types.ts): ARMOUR_LOOKS by the item's id, their models and materials (in
 * the model atlas: client/looks/models.ts appends them), and what a soldier wears (`wornArmour`). No system names an
 * armour: each reads its look.
 *
 * APPEND ONLY: a new armour's look at the end of its family's list, a new family at the end.
 */
import { ITEMS } from "../../../sim/content";
import { Registry } from "../../../sim/registry";
import type { KnownSoldier } from "../../../sim/known";
import type { MaterialDef, ModelDef } from "../model-types";
import { ARMOUR_MATERIALS } from "./materials";
import { PROTECTION_LOOKS, PROTECTION_MODELS } from "./protection";
import { JUGGERNAUT_LOOK, JUGGERNAUT_MODELS } from "./juggernaut";
import { STEALTH_LOOK, STEALTH_MODELS } from "./stealth";
import { GHILLIE_LOOK, GHILLIE_MODELS } from "./ghillie";
import { EOD_LOOK, EOD_MODELS } from "./eod";
import { RIOT_LOOK, RIOT_MODELS } from "./riot";
import { THORNS_LOOK, THORNS_MODELS } from "./thorns";
import { EXO_LOOK, EXO_MODELS } from "./exo";
import { BLAST_LOOK, BLAST_MODELS } from "./blast";
import type { ArmourLook } from "./types";

export const ARMOUR_LOOKS = new Registry<ArmourLook>("armour look").add(...PROTECTION_LOOKS, JUGGERNAUT_LOOK, STEALTH_LOOK, GHILLIE_LOOK, EOD_LOOK, RIOT_LOOK, THORNS_LOOK, EXO_LOOK, BLAST_LOOK);

/** The armours' models and their materials, in the atlas's order (models.ts appends them). */
export const ARMOUR_MODELS: readonly ModelDef[] = [...PROTECTION_MODELS, ...JUGGERNAUT_MODELS, ...STEALTH_MODELS, ...GHILLIE_MODELS, ...EOD_MODELS, ...RIOT_MODELS, ...THORNS_MODELS, ...EXO_MODELS, ...BLAST_MODELS];
export { ARMOUR_MATERIALS };
export type { MaterialDef };

/** The look of armour item `item` (undefined: it is none). */
export const armourLookOf = (item: string | null | undefined): ArmourLook | undefined => (item ? ARMOUR_LOOKS.find(item) : undefined);

/**
 * The armour soldier `s` wears: the first item it carries with an armour's look — switched on, if it is worn
 * equipment that switches. Null: none.
 */
export function wornArmour(s: Readonly<Pick<KnownSoldier, "items">>): ArmourLook | null {
  for (const it of s.items) {
    const look = ARMOUR_LOOKS.find(it.def);
    if (!look) continue;
    const worn = ITEMS.find(it.def)?.worn;
    if (worn && !worn.fixed && !it.on) continue;
    return look;
  }
  return null;
}

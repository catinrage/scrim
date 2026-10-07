/**
 * The armours' models and their materials, in the atlas's order (client/looks/models.ts appends them): each family's
 * pieces worn on the body, then what lies on the floor (pickups.ts).
 *
 * APPEND ONLY: a new armour's models at the end.
 */
import type { ModelDef } from "../model-types";
import { ARMOUR_MATERIALS } from "./materials";
import { PROTECTION_MODELS } from "./protection";
import { JUGGERNAUT_MODELS } from "./juggernaut";
import { STEALTH_MODELS } from "./stealth";
import { GHILLIE_MODELS } from "./ghillie";
import { EOD_MODELS } from "./eod";
import { RIOT_MODELS } from "./riot";
import { THORNS_MODELS } from "./thorns";
import { EXO_MODELS } from "./exo";
import { BLAST_MODELS } from "./blast";
import { PICKUP_MODELS } from "./pickups";

export const ARMOUR_MODELS: readonly ModelDef[] = [
  ...PROTECTION_MODELS,
  ...JUGGERNAUT_MODELS,
  ...STEALTH_MODELS,
  ...GHILLIE_MODELS,
  ...EOD_MODELS,
  ...RIOT_MODELS,
  ...THORNS_MODELS,
  ...EXO_MODELS,
  ...BLAST_MODELS,
  ...PICKUP_MODELS,
];

export { ARMOUR_MATERIALS };

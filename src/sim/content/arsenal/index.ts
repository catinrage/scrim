/**
 * The Phase 3 arsenal, family by family (FROZEN: each family appends to its
 * own file; this one only joins them, in a fixed order).
 */
import type { ItemDef } from "../../items/types";
import { HEAVY } from "./heavy";
import { PISTOLS } from "./pistols";
import { RIFLES } from "./rifles";
import { SHOTGUNS } from "./shotguns";
import { SMGS } from "./smgs";
import { SNIPERS } from "./snipers";

export const ARSENAL_ITEMS: readonly ItemDef[] = [...PISTOLS, ...SMGS, ...RIFLES, ...SHOTGUNS, ...SNIPERS, ...HEAVY];
export { ARSENAL_AMMO } from "./ammo";

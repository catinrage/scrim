/**
 * The Phase 3 arsenal, family by family (FROZEN: each family appends to its
 * own file; this one only joins them, in a fixed order) — and the Phase 5
 * launchers after them, with their rounds and what they fire.
 */
import type { AmmoDef, ItemDef } from "../../items/types";
import { ARSENAL_AMMO as CALIBERS } from "./ammo";
import { HEAVY } from "./heavy";
import { LAUNCHER_AMMO, LAUNCHERS } from "./launchers";
import { PISTOLS } from "./pistols";
import { RIFLES } from "./rifles";
import { SHOTGUNS } from "./shotguns";
import { SMGS } from "./smgs";
import { SNIPERS } from "./snipers";

export const ARSENAL_ITEMS: readonly ItemDef[] = [...PISTOLS, ...SMGS, ...RIFLES, ...SHOTGUNS, ...SNIPERS, ...HEAVY, ...LAUNCHERS];
export const ARSENAL_AMMO: readonly AmmoDef[] = [...CALIBERS, ...LAUNCHER_AMMO];
export { LAUNCHER_PROJECTILES } from "./launchers";

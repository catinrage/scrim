/**
 * The Phase 3 arsenal's looks and icons, family by family (FROZEN: each family
 * appends to its own file; this one only joins them, in a fixed order) — and
 * the Phase 5 launchers after them, with the looks of what they fire.
 */
import type { IconDef, ItemLook } from "../types";
import { PISTOLS_ICONS, PISTOLS_LOOKS } from "./pistols";
import { SMGS_ICONS, SMGS_LOOKS } from "./smgs";
import { RIFLES_ICONS, RIFLES_LOOKS } from "./rifles";
import { SHOTGUNS_ICONS, SHOTGUNS_LOOKS } from "./shotguns";
import { SNIPERS_ICONS, SNIPERS_LOOKS } from "./snipers";
import { HEAVY_ICONS, HEAVY_LOOKS } from "./heavy";
import { LAUNCHERS_ICONS, LAUNCHERS_LOOKS } from "./launchers";

export const ARSENAL_LOOKS: readonly ItemLook[] = [...PISTOLS_LOOKS, ...SMGS_LOOKS, ...RIFLES_LOOKS, ...SHOTGUNS_LOOKS, ...SNIPERS_LOOKS, ...HEAVY_LOOKS, ...LAUNCHERS_LOOKS];
export const ARSENAL_ICONS: readonly IconDef[] = [...PISTOLS_ICONS, ...SMGS_ICONS, ...RIFLES_ICONS, ...SHOTGUNS_ICONS, ...SNIPERS_ICONS, ...HEAVY_ICONS, ...LAUNCHERS_ICONS];
export { LAUNCHERS_PROJECTILE_LOOKS } from "./launchers";

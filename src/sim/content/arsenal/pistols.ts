/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Pistols: Glock-18, USP-S, P2000, P250, Five-SeveN, Tec-9, CZ75-Auto, Desert Eagle, R8 Revolver.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/pistols.ts and pistols-models.ts. APPEND ONLY.
 */
import type { ItemDef } from "../../items/types";

export const PISTOLS: readonly ItemDef[] = [];

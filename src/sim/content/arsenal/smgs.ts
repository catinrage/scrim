/**
 * The Phase 3 arsenal (docs/ROADMAP.md): SMGs: MAC-10, MP9, MP7, MP5-SD, UMP-45, P90, PP-Bizon.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/smgs.ts and smgs-models.ts. APPEND ONLY.
 */
import type { ItemDef } from "../../items/types";

export const SMGS: readonly ItemDef[] = [];

/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Rifles: Galil AR, FAMAS, AK-47, M4A4, M4A1-S, SG 553, AUG, FN F2000.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/rifles.ts and rifles-models.ts. APPEND ONLY.
 */
import type { ItemDef } from "../../items/types";

export const RIFLES: readonly ItemDef[] = [];

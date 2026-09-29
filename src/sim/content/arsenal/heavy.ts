/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Heavy: M249, Negev (primaries, as in CS), M134 minigun (heavy category).
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/heavy.ts and heavy-models.ts. APPEND ONLY.
 */
import type { ItemDef } from "../../items/types";

export const HEAVY: readonly ItemDef[] = [];

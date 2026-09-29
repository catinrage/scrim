/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Shotguns: Nova, XM1014, Sawed-Off, MAG-7.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/shotguns.ts and shotguns-models.ts. APPEND ONLY.
 */
import type { ItemDef } from "../../items/types";

export const SHOTGUNS: readonly ItemDef[] = [];

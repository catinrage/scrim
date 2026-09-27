/**
 * soldier track systems (own file: edit freely). M2 replaces the placeholder
 * discs with the rigged soldier (rig + shader, contact and sun shadows).
 */
import type { SystemFactory } from "../system";
import { placeholderSoldierSystem } from "./placeholder-soldier";

export const SOLDIER_SYSTEMS: readonly SystemFactory[] = [placeholderSoldierSystem];

/**
 * The freeze grenade's client systems (Phase 5; own file: edit freely): its burst and the thaw's falling ice
 * (cryo-fx.ts). Its frost is the areas system's (area-frost.ts), the ice on bodies the status effects' (status-ice.ts).
 */
import type { SystemFactory } from "../system";
import { cryoSystem } from "./cryo-fx";

export const CRYO_SYSTEMS: readonly SystemFactory[] = [cryoSystem];

/**
 * The equipment track's systems (Phase 6 and P7d; own file: edit freely): the local player's view through its kit
 * and statuses (kit-view.ts), and what statuses look like on the bodies (status-fx.ts).
 */
import type { SystemFactory } from "../system";
import { kitViewSystem } from "./kit-view";
import { statusFxSystem } from "./status-fx";

export const EQUIPMENT_SYSTEMS: readonly SystemFactory[] = [kitViewSystem, statusFxSystem];

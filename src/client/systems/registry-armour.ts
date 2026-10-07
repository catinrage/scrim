/**
 * Body armour's client systems (client/looks/armour/; own list: edit freely): what the armours show beside the body —
 * heavy steps' dust, a stealth suit's bent air and ripples, thorns' glint (systems/armour-fx.ts). The body itself is the
 * soldiers system's (client/rig/armour-draw.ts).
 */
import type { SystemFactory } from "../system";
import { armourFxSystem } from "./armour-fx";

export const ARMOUR_SYSTEMS: readonly SystemFactory[] = [armourFxSystem];

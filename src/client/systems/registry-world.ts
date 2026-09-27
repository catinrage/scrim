/**
 * world+light track systems (own file: edit freely). Planned: props (palms,
 * domes, lamps), dust motes, fog of war.
 */
import type { SystemFactory } from "../system";
import { mapLightsSystem } from "./map-lights";
import { skySystem } from "./sky";

export const WORLD_SYSTEMS: readonly SystemFactory[] = [skySystem, mapLightsSystem];

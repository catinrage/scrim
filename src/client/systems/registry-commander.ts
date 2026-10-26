/**
 * Base war's client systems (own list: edit freely): the commander's view — its camera, its map layer, its bars, its
 * units up close (client/commander/). Last but spectating's: it takes the camera over the soldier's.
 */
import type { SystemFactory } from "../system";
import { commanderSystem } from "../commander/system";

export const COMMANDER_SYSTEMS: readonly SystemFactory[] = [commanderSystem];

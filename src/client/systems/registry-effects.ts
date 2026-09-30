/**
 * effects track systems (own file: edit freely): the effects system (sim
 * events → muzzle flashes and their lights, tracers, casings, impacts, decals,
 * blood, grenades' arcs and trails, explosions, smoke, shockwaves, shake and
 * kick, post layers).
 */
import type { SystemFactory } from "../system";
import { areasSystem } from "./areas";
import { effectsSystem } from "./effects";
import { meleeFxSystem } from "./melee-fx";
import { projectilesSystem } from "./projectiles";

/**
 * The effects, then what shows round projectiles without a grenade look (foundation P4: a rocket's flame, light and
 * smoke; glints), then the areas (P5).
 */
export const EFFECTS_SYSTEMS: readonly SystemFactory[] = [effectsSystem, projectilesSystem, areasSystem, meleeFxSystem];

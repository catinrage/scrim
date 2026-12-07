/**
 * effects track systems (own file: edit freely): the effects system (sim
 * events → muzzle flashes and their lights, tracers, casings, impacts, decals,
 * blood, grenades' arcs and trails, explosions, smoke, shockwaves, shake and
 * kick, post layers).
 */
import type { SystemFactory } from "../system";
import { areasSystem } from "./areas";
import { customVfxSystem } from "./custom-vfx";
import { effectsSystem } from "./effects";
import { meleeFxSystem } from "./melee-fx";
import { projectilesSystem } from "./projectiles";
import { deployablesSystem } from "./deployables";
import { flaresSystem } from "./flares";
import { heistSecuritySystem } from "./heist-security";

/**
 * The effects, then what shows round projectiles without a grenade look (foundation P4: a rocket's flame, light and
 * smoke; glints), then the areas (P5), then the deployables (Phase 5: mines, satchels) and what burns (flares).
 */
export const EFFECTS_SYSTEMS: readonly SystemFactory[] = [effectsSystem, customVfxSystem, projectilesSystem, areasSystem, deployablesSystem, flaresSystem, meleeFxSystem, heistSecuritySystem];

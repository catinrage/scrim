/**
 * effects track systems (own file: edit freely): the effects system (sim
 * events → muzzle flashes and their lights, tracers, casings, impacts, decals,
 * blood, grenades, explosions, smoke, shockwaves, shake and kick, post layers).
 */
import type { SystemFactory } from "../system";
import { areasSystem } from "./areas";
import { effectsSystem } from "./effects";
import { projectilesSystem } from "./projectiles";

/** The effects, then what flies without a look of its own (foundation P4: test rockets and shells), then the areas (P5). */
export const EFFECTS_SYSTEMS: readonly SystemFactory[] = [effectsSystem, projectilesSystem, areasSystem];

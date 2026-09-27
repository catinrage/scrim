/**
 * effects track systems (own file: edit freely): the effects system (sim
 * events → muzzle flashes and their lights, tracers, casings, impacts, decals,
 * blood, grenades, explosions, smoke, shockwaves, shake and kick, post layers).
 */
import type { SystemFactory } from "../system";
import { effectsSystem } from "./effects";

export const EFFECTS_SYSTEMS: readonly SystemFactory[] = [effectsSystem];

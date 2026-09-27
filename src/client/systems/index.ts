/**
 * Client system registry. APPEND-ONLY, one line per system; order is draw
 * order within a frame (the sky first, so later systems can read it).
 *
 * Planned lines (by track):
 *   world+light  sky, map-lights, props (palms, domes, lamps), dust motes
 *   soldier      soldiers (rig + shader), replacing placeholder-soldier
 *   effects      effects (muzzle flash, tracers, casings, impacts, decals, smoke, explosions, shake)
 *   audio        audio (director: events → synthesized sound, wall echoes)
 *   ui           hud (crosshair, ammo, kill feed, radar), sandbox panel, pause
 */
import type { SystemFactory } from "../system";
import { mapLightsSystem } from "./map-lights";
import { placeholderSoldierSystem } from "./placeholder-soldier";
import { skySystem } from "./sky";

export const SYSTEM_FACTORIES: readonly SystemFactory[] = [
  skySystem,
  mapLightsSystem,
  placeholderSoldierSystem,
];

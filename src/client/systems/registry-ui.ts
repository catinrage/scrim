/**
 * ui track systems (own file: edit freely): the HUD (crosshair, ammo,
 * health, hit markers, kill feed, radar, name tags, damage numbers, hints,
 * respawn prompt), the scoreboard, the sandbox panel, pause and settings, the
 * debug views and the sound pings in the world (systems/hud.ts).
 */
import type { SystemFactory } from "../system";
import { hudSystem } from "./hud";

export const UI_SYSTEMS: readonly SystemFactory[] = [hudSystem];

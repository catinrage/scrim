/**
 * Core identifiers and constants of the simulation. Pure data, no DOM/WebGL.
 * Units: metres (1 tile = 1 m), seconds, radians. World axes: x right, y down
 * (screen-aligned; the camera never rotates), z up. Angles follow atan2(dy, dx).
 */

/** Simulation ticks per second. */
export const TICK_RATE = 64;
/** Seconds per tick. */
export const TICK_DT = 1 / TICK_RATE;

/** 0 = desert raiders, 1 = task force. */
export type Team = 0 | 1;
export const TEAMS: readonly Team[] = [0, 1];

/** Inventory slots: 0 primary, 1 sidearm, 2 knife, 3 grenades. */
export type Slot = 0 | 1 | 2 | 3;
export const SLOT = { Primary: 0, Sidearm: 1, Knife: 2, Grenade: 3 } as const;
export const SLOT_COUNT = 4;

export type GunId = "carbine" | "scattergun" | "longshot" | "sidearm";
export type GrenadeKind = "he" | "flash" | "smoke";
export type WeaponId = GunId | "knife" | GrenadeKind;
export const GRENADE_KINDS: readonly GrenadeKind[] = ["he", "flash", "smoke"];

/** What dealt damage (a weapon, or the world). */
export type DamageSource = WeaponId | "world";

/** Soldier body. */
export const SOLDIER_RADIUS = 0.3;
/** Eye height (line of sight, fog of war). */
export const EYE_HEIGHT = 1.6;
/** Muzzle / chest height: bullets travel at this height; the crosshair is unprojected here. */
export const AIM_HEIGHT = 1.2;
export const MAX_HP = 100;
export const MAX_ARMOUR = 100;

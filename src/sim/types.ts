/**
 * Core identifiers and constants of the simulation. Pure data, no DOM/WebGL.
 * Units: metres (1 tile = 1 m), seconds, radians. World axes: x right, y down
 * (screen-aligned; the camera never rotates), z up. Angles follow atan2(dy, dx).
 */

/** Simulation ticks per second. */
export const TICK_RATE = 64;
/** Seconds per tick. */
export const TICK_DT = 1 / TICK_RATE;
/**
 * Ticks a human soldier's last command is held when a tick brings it none (a quarter of a second): the default
 * `rules.commandHold` (the missing-command policy: sim/sim.ts `CommandSet`, sim/command.ts `holdCommand`).
 */
export const COMMAND_HOLD_TICKS = 16;

/**
 * A team: an index into `state.teams`, the teams in play (sim/teams/teams.ts;
 * the sandbox's are 0 the raiders and 1 the task force). Who is whose friend
 * is the relations', never a comparison of two teams.
 */
export type TeamId = number;
/** No team: the map, a dummy, a thing nobody owns. */
export const NO_TEAM = -1;
/** A team index: the name from before teams were data (foundation P6a), kept for the code written against it. */
export type Team = TeamId;

/**
 * Today's closed unions, going as their last readers do: the bots' tables
 * (GunId: P3c's item hints), the grenades in flight (GrenadeKind: P4's
 * projectile definitions), the legacy models' tables (WeaponId: P7b); a rack
 * marker holds any item since the Phase 3 arsenal. Events, the looks and the
 * inventory name items by id (ItemId) since P3b and P7a.
 */
export type GunId = "carbine" | "scattergun" | "longshot" | "sidearm";
export type GrenadeKind = "he" | "flash" | "smoke";
export type WeaponId = GunId | "knife" | GrenadeKind;
export const GRENADE_KINDS: readonly GrenadeKind[] = ["he", "flash", "smoke"];

/** Soldier body. */
export const SOLDIER_RADIUS = 0.3;
/** Eye height (line of sight, fog of war). */
export const EYE_HEIGHT = 1.6;
/** Muzzle / chest height: bullets travel at this height; the crosshair is unprojected here. */
export const AIM_HEIGHT = 1.2;
export const MAX_HP = 100;
export const MAX_ARMOUR = 100;

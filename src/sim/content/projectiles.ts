/**
 * What flies (docs/design/foundation.md §3.6 "Projectiles", F4): today's three
 * grenades as projectile definitions, with every number the grenade code had
 * — the bounce physics (was GRENADE, sim/grenade-physics.ts), the fuses (was
 * FUSE), the HE's blast and bang (was HE, sim/blast.ts), the flashbang's
 * light, surroundings and bang (were FLASH, ENCLOSE and BANG, sim/flash.ts)
 * and the smoke's cloud. The golden master holds them to the old code, tick
 * for tick.
 */
import type { BlastPayload, BounceDef, FlashPayload, ProjectileDef } from "../projectiles/types";

/** How today's grenades bounce, roll and rest (sim/projectiles/motion-bounce.ts). */
export const GRENADE_BOUNCE = {
  substeps: 4,
  wallRestitution: 0.5,
  wallFriction: 0.15,
  floorRestitution: 0.35,
  floorFriction: 0.45,
  rollSpeed: 1.0,
  quietImpact: 0.4,
} as const satisfies BounceDef;

/** A grenade's body in flight: a 6 cm ball under gravity, no drag, tumbling at up to 16 rad/s. */
const GRENADE_BODY = { motion: "bounce", radius: 0.06, gravity: 9.8, drag: 0, bounce: GRENADE_BOUNCE, hitsBodies: false, tumble: 16 } as const;

/**
 * The HE's blast: up to 95 damage at the body, nothing from 4.5 m; its centre
 * 0.2 m over the grenade, reaching for the torso at 1.0 m; half the facing
 * armour classes (a Humvee's sides, not a tank's); it shoves loose things and
 * blows a hole through smoke; the wall tiles it reaches take its whole damage
 * (the map's own are unbreakable: what is built breaks). Its bang (`deafened`):
 * whole within 3 m, fading out by 14 m, half through a wall — numb for ~4 s
 * at arm's length, ~2 s at 8 m.
 */
export const HE_BLAST = {
  kind: "blast",
  damage: 95,
  radius: 4.5,
  lift: 0.2,
  bodyZ: 1.0,
  penetration: 0.5,
  push: true,
  carve: true,
  tiles: 1,
  bang: { near: 3, far: 14, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

/**
 * The flashbang's pop (the flashbang rework, sim/projectiles/flash.ts): the
 * flash 0.2 m over the grenade; direct glare whole to 3 m, none from 18 m;
 * reflected glare 0.42 in the open to 0.85 in a room, whole to 1.5 m, none
 * from 14 m; a whole whiteout holds 3 s; the surroundings judged by 16 rays at
 * 1 m out to 6 m; the bang whole to 2 m, none from 16 m, half through a wall,
 * dazing past 0.4.
 */
export const FLASHBANG_POP = {
  kind: "flashbang",
  lift: 0.2,
  light: { near: 3, far: 18, reflectOpen: 0.42, reflectIn: 0.85, reflectNear: 1.5, reflectFar: 14, holdMax: 3, min: 0.03 },
  enclose: { rays: 16, near: 2, reach: 6, z: 1, from: 0.2, full: 0.9 },
  bang: { near: 2, far: 16, throughWall: 0.5, dazeFrom: 0.4, min: 0.05, z: 1 },
} as const satisfies FlashPayload;

/** The HE grenade: it goes off 1.6 s after the throw. (What a round that meets it in the air does: `intercept`, sim/projectiles/intercept.ts.) */
export const HE_PROJECTILE: ProjectileDef = { id: "he", ...GRENADE_BODY, fuse: 1.6, trigger: "fuse", payload: HE_BLAST, intercept: "detonate" };

/** The flashbang: it pops 1.4 s after the throw. */
export const FLASH_PROJECTILE: ProjectileDef = { id: "flash", ...GRENADE_BODY, fuse: 1.4, trigger: "fuse", payload: FLASHBANG_POP, intercept: "detonate" };

/** The smoke grenade: its cloud starts once the canister rests, or 1.5 s after the throw at the latest. */
export const SMOKE_PROJECTILE: ProjectileDef = { id: "smoke", ...GRENADE_BODY, fuse: 1.5, trigger: "rest-or-fuse", payload: { kind: "area", area: "smoke" }, intercept: "destroy" };

/** Today's three, in the grenade belt's order. */
export const GRENADE_PROJECTILES: readonly ProjectileDef[] = [HE_PROJECTILE, FLASH_PROJECTILE, SMOKE_PROJECTILE];

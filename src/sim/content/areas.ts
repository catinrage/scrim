/**
 * What lies over the world for a while (docs/design/foundation.md §3.7
 * "Areas", F5): each area as a definition (sim/areas/types.ts), stepped by the
 * `area` entity kind (sim/areas/area.ts). APPEND-ONLY: a new area goes at the
 * end of AREA_DEFS.
 */
import type { AreaDef } from "../areas/types";

/**
 * A smoke grenade's cloud, with every number the smoke code had: 3.5 m in
 * radius once swollen (2 s), dense enough to block sight for 15 s, then
 * thinning away over 2.5 s; it leans downwind at 5 % of the wind, ≤ 0.3 m/s;
 * dense smoke (≥ 0.5) hides what is more than 0.75 m into it; bullets carve
 * 0.45 m tunnels through it that fill back in over 1.75 s, blasts holes of
 * their radius over 3 s, 16 at most; 16 clouds at once (the GPU's budget).
 */
export const SMOKE_AREA = {
  id: "smoke",
  radius: 3.5,
  duration: 15 + 2.5 * 0.5,
  swell: 2,
  fade: 2.5,
  pool: false,
  drift: { share: 0.05, max: 0.3 },
  sight: { blocks: 0.5, depth: 0.75 },
  carve: { bullet: { radius: 0.45, refill: 1.75 }, blast: { radius: 4.5, refill: 3 }, max: 16 },
  max: 16,
} as const satisfies AreaDef;

/**
 * A burning pool (a Molotov's fuel): it runs out over 0.8 s to 2.5 m, burns
 * 7 s and dies down over its last 1.2 s; it lies on the floor where it broke
 * (a pool: only floor at that level, never through or over a wall or onto a
 * crate); whoever stands in it burns — `burning` at 7.5 (60 a second: the user's call, three times the first 20) held
 * half a second past each dose, dosed four times a second, below 1.2 m of it;
 * a smoke cloud that reaches it puts it out (CS2), fast; on planks it creeps
 * outward (0.15 m/s, to 1.3 × its radius), on earth slower; rain and a wet
 * ground shorten it (up to 2.5 × faster) and lower it (to 40 %).
 */
export const FIRE_AREA = {
  id: "fire",
  radius: 2.5,
  duration: 7,
  swell: 0.8,
  fade: 1.2,
  pool: true,
  apply: { status: "burning", dose: 7.5, hold: 0.5, every: 0.25, z0: 0, z1: 1.2, who: "all" },
  smotheredBy: [
    { area: "smoke", rate: 4 },
    { area: "frost", rate: 6 },
  ],
  spread: { creep: 0.15, reach: 1.3, surfaces: { wood: 1, cloth: 1, earth: 0.35 } },
  damp: { life: 1.5, strength: 0.6 },
  max: 8,
  light: 5,
  heat: 1.25,
  heard: 45,
} as const satisfies AreaDef;

/**
 * Small scattered flames (a flamethrower's stream where it lands, burning
 * debris, a wreck): 0.8 m, 4 s; `burning` at 1.5 (12 a second) to whoever
 * stands in one; smoke puts them out faster still; rain soon.
 */
export const FIRE_PATCH_AREA = {
  id: "fire-patch",
  radius: 0.8,
  duration: 4,
  swell: 0.2,
  fade: 0.8,
  pool: true,
  apply: { status: "burning", dose: 1.5, hold: 0.5, every: 0.25, z0: 0, z1: 1, who: "all" },
  smotheredBy: [
    { area: "smoke", rate: 6 },
    { area: "frost", rate: 8 },
  ],
  damp: { life: 2, strength: 0.7 },
  max: 32,
  light: 2.5,
  heat: 1.4,
  heard: 45,
} as const satisfies AreaDef;

/**
 * A toxic cloud (a gas grenade): 4 m across, swelling over 2.5 s, 14 s, thinning
 * over its last 3 s; it rolls on the wind (a quarter of it, ≤ 1 m/s) and fills
 * the space it is in to 2 m (it flows over low cover, never through a wall);
 * whoever breathes it is `gassed` (6 a second, a worse aim, a slower walk —
 * a gas mask keeps it off: the status's blockedBy), dosed twice a second. It
 * hides nothing (the design's "thins sight a little" is for later) and is not
 * carved: a bullet's wake does not clear a heavy gas, and a tunnel would
 * show nothing.
 */
export const GAS_AREA = {
  id: "gas",
  radius: 4,
  duration: 14,
  swell: 2.5,
  fade: 3,
  pool: false,
  drift: { share: 0.25, max: 1 },
  apply: { status: "gassed", dose: 1, every: 0.5, z0: 0, z1: 2, who: "all" },
  max: 8,
} as const satisfies AreaDef;

/**
 * A flare burning on the ground: a hot red light for 40 s, dying over its
 * last 5 s; by night its light shows its thrower's enemies within 7 m of it
 * to his team (`spotted`, the team's radar), where a line from it reaches
 * them over the tile height field.
 */
export const FLARE_AREA = {
  id: "flare",
  radius: 0.5,
  duration: 40,
  swell: 0.3,
  fade: 5,
  pool: true,
  apply: { status: "spotted", dose: 1, hold: 0.6, every: 0.5, z0: 0.3, z1: 1.2, reach: 7, who: "hostile", dark: 0.5 },
  max: 8,
  light: 7,
  heat: 2.4,
} as const satisfies AreaDef;

/**
 * A mode's rule area (a bomb site, a rescue zone, a capture point): invisible,
 * whole at once and until the mode removes it (its radius the mode's); it
 * does nothing itself — the mode asks who is in it (sim/areas/apply.ts
 * `inArea`).
 */
export const ZONE_AREA = {
  id: "zone",
  radius: 4,
  duration: -1,
  swell: 0,
  fade: 0,
  pool: false,
  max: 32,
} as const satisfies AreaDef;

/**
 * appended (the freeze grenade, content/cryo.ts) Its freezing vapour: it rolls out low from the burst to 4.5 m (over
 * 1 s), lasts 6 s and thins over its last 2 s; it creeps a little on the wind (8 %, ≤ 0.25 m/s) and fills the space
 * it is in to 1.2 m — over low cover, never through a wall; whoever stands in it is `chilled` (dosed four times a
 * second, held 3 s past the last dose) and its fire put out. It puts out a Molotov's pool and a flamethrower's
 * patches it reaches, fast (their `smotheredBy`); heat melts it faster: fire at its heart, slowly (its own
 * `smotheredBy`), a blast in it (`thaw`: half its strength at most). It hides nothing and is not carved.
 */
export const FROST_AREA = {
  id: "frost",
  radius: 4.5,
  duration: 6,
  swell: 1,
  fade: 2,
  pool: false,
  drift: { share: 0.08, max: 0.25 },
  apply: { status: "chilled", dose: 1, hold: 3, every: 0.25, z0: 0, z1: 1.2, who: "all" },
  smotheredBy: [
    { area: "fire", rate: 1 },
    { area: "fire-patch", rate: 1 },
  ],
  thaw: { blast: 0.5 },
  max: 8,
} as const satisfies AreaDef;

/**
 * appended (Heist, sim/teams/mode-heist.ts) The way out: a mode's rule area with a mark on the ground — whole at once
 * and until the mode removes it, its radius the map's (its `extraction` placement's); a thief who stands in it with the
 * loot has got away. It does nothing itself: the mode asks who is in it (`inArea`).
 */
export const EXTRACTION_AREA = {
  id: "extraction",
  radius: 2.5,
  duration: -1,
  swell: 0,
  fade: 0,
  pool: false,
  max: 8,
} as const satisfies AreaDef;

/**
 * appended (a rocket's smoke: sim/projectiles/trail.ts) What a rocket leaves along its path and a recoilless tube's
 * backblast behind it: smoke as a smoke grenade's is — dense, it hides what lies more than 0.75 m into it; bullets and
 * blasts carve it (4 holes a puff); it fills the space it is in, never through a wall — only small and brief, laid
 * puff by puff: each puff's size and life are what laid it says (its projectile's `trail`, its tube's
 * `backblast.smoke`), 1 m and 4.5 s when it says nothing; it swells in 0.35 s and thins over its last 1.5 s. No
 * canister feeds it: it rides the wind more freely than a grenade's cloud (a quarter of it, ≤ 0.8 m/s). 64 puffs at
 * once over every rocket in the world (~4 simultaneous RPG trails + backblasts): the oldest goes first.
 */
export const ROCKET_SMOKE_AREA = {
  id: "rocket-smoke",
  radius: 1,
  duration: 4.5,
  swell: 0.35,
  fade: 1.5,
  pool: false,
  drift: { share: 0.25, max: 0.8 },
  sight: SMOKE_AREA.sight,
  carve: { bullet: SMOKE_AREA.carve.bullet, blast: SMOKE_AREA.carve.blast, max: 4 },
  max: 64,
} as const satisfies AreaDef;

/** Every area, in the registry's order. */
export const AREA_DEFS: readonly AreaDef[] = [SMOKE_AREA, FIRE_AREA, FIRE_PATCH_AREA, GAS_AREA, FLARE_AREA, ZONE_AREA, FROST_AREA, EXTRACTION_AREA];

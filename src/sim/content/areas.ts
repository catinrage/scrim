/**
 * What lies over the world for a while (docs/design/foundation.md §3.7
 * "Areas", F5): each area as a definition (sim/areas/types.ts), stepped by the
 * `area` entity kind (sim/areas/area.ts). APPEND-ONLY: a new area goes at the
 * end of AREA_DEFS.
 */
import type { AreaDef } from "../areas/types";

/**
 * A smoke grenade's cloud, with every number the smoke code had: 3.5 m
 * across once swollen (2 s), dense enough to block sight for 15 s, then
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

/** Every area, in the registry's order. */
export const AREA_DEFS: readonly AreaDef[] = [SMOKE_AREA];

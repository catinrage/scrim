/**
 * How big and thick a smoke cloud is at its age (PLAN §4: it swells for 2 s,
 * blocks sight for about 15 s, then thins out). One function, so the sim's
 * line of sight (bots, fog of war), the renderer's eye occlusion and the smoke
 * particles all agree. Owned by the sim track (M4 tunes the numbers, never the
 * signature). The numbers are the smoke area's (content/areas.ts SMOKE_AREA,
 * foundation P5); any area's extent by its own definition is `extentAt`
 * (sim/areas/area.ts `areaExtent`).
 */
import { AREAS } from "./content";
import { SMOKE_AREA } from "./content/areas";
import type { SmokeCloud } from "./state";

/** Seconds to swell from nothing to full radius. */
export const SMOKE_SWELL = SMOKE_AREA.swell;
/** Seconds at the end over which it thins out. */
export const SMOKE_FADE = SMOKE_AREA.fade;
/** Below this density a cloud no longer blocks sight. */
export const SMOKE_BLOCKS_SIGHT = SMOKE_AREA.sight.blocks;

export interface SmokeExtent {
  /** Current radius (m). */
  radius: number;
  /** Opacity 0..1: 1 while it holds, falling to 0 as it thins out. */
  density: number;
}

/**
 * The extent of anything that swells over `swell` s to `radius`, lasts
 * `duration` s (−1: until removed) and thins out over its last `fade` s, at
 * `age` (written into `out`). Swell and fade of 0: whole at once, to the end.
 */
export function extentAt(age: number, duration: number, radius: number, swell: number, fade: number, out: SmokeExtent): SmokeExtent {
  const grown = swell > 0 ? Math.min(1, Math.max(0, age / swell)) : 1;
  const left = duration < 0 ? Infinity : duration - age;
  out.radius = radius * Math.sqrt(grown);
  out.density = (fade > 0 ? Math.min(1, Math.max(0, left / fade)) : left > 0 ? 1 : 0) * Math.min(1, grown * 2);
  return out;
}

/**
 * Current radius and density of a cloud (writes into `out` when given): an
 * area's by its definition's swell and fade (sim/areas/), a cloud made by
 * hand (no `def`) by the smoke's.
 */
export function smokeExtent(c: Readonly<SmokeCloud>, out: SmokeExtent = { radius: 0, density: 0 }): SmokeExtent {
  const id = (c as { readonly def?: string }).def;
  const def = id === undefined ? undefined : AREAS.find(id);
  return extentAt(c.age, c.duration, c.radius, def?.swell ?? SMOKE_SWELL, def?.fade ?? SMOKE_FADE, out);
}

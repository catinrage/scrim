/**
 * How big and thick a smoke cloud is at its age (PLAN §4: it swells for 2 s,
 * blocks sight for about 15 s, then thins out). One function, so the sim's
 * line of sight (bots, fog of war), the renderer's eye occlusion and the smoke
 * particles all agree. Owned by the sim track (M4 tunes the numbers, never the
 * signature).
 */
import type { SmokeCloud } from "./state";

/** Seconds to swell from nothing to full radius. */
export const SMOKE_SWELL = 2;
/** Seconds at the end over which it thins out. */
export const SMOKE_FADE = 2.5;
/** Below this density a cloud no longer blocks sight. */
export const SMOKE_BLOCKS_SIGHT = 0.5;

export interface SmokeExtent {
  /** Current radius (m). */
  radius: number;
  /** Opacity 0..1: 1 while it holds, falling to 0 as it thins out. */
  density: number;
}

/** Current radius and density of a cloud (writes into `out` when given). */
export function smokeExtent(c: Readonly<SmokeCloud>, out: SmokeExtent = { radius: 0, density: 0 }): SmokeExtent {
  const swell = Math.min(1, Math.max(0, c.age / SMOKE_SWELL));
  const left = c.duration - c.age;
  out.radius = c.radius * Math.sqrt(swell);
  out.density = Math.min(1, Math.max(0, left / SMOKE_FADE)) * Math.min(1, swell * 2);
  return out;
}

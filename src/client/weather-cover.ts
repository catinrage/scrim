/**
 * Where snow lies and rain wets (weather round): the CPU twin of the scene
 * shader's rules in glsl/weather-surface.ts (applySnow, rainExposure), so
 * they are tested on real maps (tests/weather-snow.test.ts) — the way
 * client/smoke-veil.ts twins its shader.
 *
 * - Nothing settles under a roof: covered tiles stay dry and bare (the
 *   shader reads the same flag through the wall-distance field's covered
 *   channel, softened across the edge).
 * - Snow drifts in the lee of walls: a solid standing up to ~2.1 m upwind of
 *   a spot, taller than the spot, piles snow on it, the more the nearer and
 *   taller; it scours the open ground a little in a gale.
 */
import type { GameMap } from "../sim/game-map";

/** How far upwind (m) a solid still shelters a spot, the samples the shader takes along it, and how tall counts. */
import { LEE_HEIGHT, LEE_REACH, LEE_STEPS } from "../render/render-constants";
export { LEE_HEIGHT, LEE_REACH, LEE_STEPS };

/** 0..1: how much a spot at (x, y), `z` high, lies in the lee of the solids upwind of it (wind blowing along (wx, wy)). */
export function leeOf(map: GameMap, x: number, y: number, z: number, wx: number, wy: number): number {
  const speed = Math.hypot(wx, wy);
  const dx = speed > 0.05 ? wx / speed : 0.93;
  const dy = speed > 0.05 ? wy / speed : 0.37;
  let lee = 0;
  for (const d of LEE_STEPS) {
    const h = map.heightAt(Math.floor(x - dx * d), Math.floor(y - dy * d));
    if (h > z + 0.3) lee = Math.max(lee, (1 - d / LEE_REACH) * Math.min(1, (h - z) / LEE_HEIGHT));
  }
  return lee;
}

/** Can snow settle (and rain fall) on the top at (x, y)? Not under a roof. */
export function openToSky(map: GameMap, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return !map.isCovered(tx, ty) || map.heightAt(tx, ty) >= 2.2;
}

/**
 * How deep snow lies at a spot (the shader's `depth` before its smoothstep, without the ground's own grain):
 * `cover` the snow lying (0..1), `lee` from leeOf, `blowing` 0..1 a gale scouring the open.
 */
export function snowDepth(cover: number, lee: number, blowing: number): number {
  return cover * 0.97 + lee * cover * 0.9 - blowing * 0.18 * (1 - lee);
}

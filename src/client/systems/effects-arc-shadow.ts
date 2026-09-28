/**
 * The held grenade's arc, cast along the sun (feedback round polish): where
 * a point in the air throws its shadow onto the tile height field — the
 * floor or a solid's top — so the arc's dots read how high the throw flies,
 * like the grenade's own shadow in flight. None where the sun cannot make
 * one: a solid or a roof between the point and the sun, the ray meeting a
 * wall's face or a roofed floor, or a sun too low (its shadow would stretch
 * across the map). The CPU walks the same height field the scene's sun
 * shadow does (render/glsl/lighting-sun.ts), in small steps.
 */
import type { GameMap } from "../../sim/game-map";
import { COVERED_ROOF_HEIGHT, MAX_TILE_HEIGHT } from "../../sim/map-types";

/** Below this sine of the sun's elevation there is no shadow (golden hour is sin 22° = 0.37). */
export const MIN_SUN = 0.2;
/** Along-the-floor step of the walks (m): finer than a tile, so a corner is not skipped. */
const STEP = 0.1;
/** Points this close to the ground under them cast nothing (the dot sits in its own shadow). */
const MIN_HEIGHT = 0.05;

/** Is (x, y, z) inside a solid or under a roof? */
function blocked(map: GameMap, x: number, y: number, z: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return z < map.heightAt(tx, ty) || (z < COVERED_ROOF_HEIGHT && map.isCovered(tx, ty));
}

/**
 * Where the point (x, y, z) casts its shadow with the sun along `sun` (unit,
 * toward the sun, z up): writes it into `out` and returns true, or false when
 * there is none.
 */
export function sunShadowAt(map: GameMap, x: number, y: number, z: number, sun: readonly [number, number, number], out: { x: number; y: number; z: number }): boolean {
  if (sun[2] < MIN_SUN) return false;
  const ground = map.groundAt(x, y);
  if (z - ground < MIN_HEIGHT || blocked(map, x, y, z)) return false;
  // Floor offset toward the sun per metre of height, and the height step per floor step.
  const lx = sun[0] / sun[2];
  const ly = sun[1] / sun[2];
  const lean = Math.hypot(lx, ly);
  const dz = lean > 1e-6 ? STEP / lean : Infinity;
  // Toward the sun: clear of every solid and roof until above the tallest.
  for (let u = dz; z + u < MAX_TILE_HEIGHT; u += dz) {
    if (blocked(map, x + lx * u, y + ly * u, z + u)) return false;
  }
  // Away from it, down the ray, until it meets the height field.
  let d = 0;
  for (;;) {
    const next = Math.min(d + dz, z);
    const px = x - lx * next;
    const py = y - ly * next;
    const g = map.groundAt(px, py);
    if (z - next <= g || next >= z) {
      // Met a top (or the floor) from above: the ray comes down onto it at height g, after the last step.
      const at = z - g;
      out.x = x - lx * at;
      out.y = y - ly * at;
      out.z = g;
      // Otherwise it met the side of a solid: the shadow would be on a wall's face.
      return at >= d && map.groundAt(out.x, out.y) === g && !map.isCovered(Math.floor(out.x), Math.floor(out.y));
    }
    if (blocked(map, px, py, z - next)) return false;
    d = next;
  }
}

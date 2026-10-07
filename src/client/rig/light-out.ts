/**
 * A light carried on a body kept out of the wall the body is pressed against (the user's "the flashlight shines
 * through the wall"): a lamp on a shoulder, a muzzle flash, a laser's glow.
 */
import { traceLine, type HeightQuery } from "../../sim/hitscan";

/** How far a carried light stays from the face of a wall it pokes into (m). */
const LIGHT_CLEARANCE = 0.04;

/**
 * A light carried by a soldier (a lamp on its shoulder, a muzzle flash) held from the soldier's centre (x, y): flush
 * against a wall it pokes into, so a light inside a solid at least as tall as itself is pulled back along the line
 * from the centre to just in front of the face (the one 2.5D line rule, level at the light's height) — it lights the
 * room, not the far side of the wall. Over a lower solid (a crate) it stays: the light rows count that tile, so the
 * crate still shadows the floor behind it.
 */
export function keepLightOut(map: HeightQuery, x: number, y: number, light: { x: number; y: number; z: number }): void {
  const len = Math.hypot(light.x - x, light.y - y);
  if (len < 1e-6) return;
  const hit = traceLine(map, x, y, light.z, (light.x - x) / len, (light.y - y) / len, 0, len);
  if (!hit) return;
  const t = Math.max(0, hit.t - LIGHT_CLEARANCE) / len;
  light.x = x + (light.x - x) * t;
  light.y = y + (light.y - y) * t;
}

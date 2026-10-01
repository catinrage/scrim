/**
 * Roofs (the emplacements' playtest: "mortar shells must not land in a roofed area"; "under a roof a shell's burst
 * does not hurt you — a little shake and ringing ears"). Every covered tile — an arcade, a hall's inside, the
 * checkpoint's canopy, the vehicle bay's shed, the market stalls under their awnings — carries a roof at
 * COVERED_ROOF_HEIGHT. What comes down on it from above strikes it there (sim/projectiles/sweep.ts: the ballistic and
 * rocket motions — a shell, a 40 mm round, a rocket), and the roof keeps what goes off up there from those under it:
 * a line that passes through the roof's plane over a covered tile is blocked as a wall blocks one — a blast's reach
 * (its blow and its push: sim/projectiles/blast-reach.ts), a bang's share through a wall (sim/projectiles/bang.ts),
 * the client's shake. An area that would start on a roof (a smoke shell's cloud) pours off the roof's nearest open
 * edge instead (`pourOff`), or is lost up there when none is near.
 */
import * as smath from "../core/smath";
import { COVERED_ROOF_HEIGHT } from "./map-types";

/** What the roof rules need of a map (GameMap has it all; without `isCovered` there are no roofs). */
export interface RoofQuery {
  isCovered?(tx: number, ty: number): boolean;
}

/** A map the pour can walk: its tiles, open or not. */
export interface PourMap extends Required<RoofQuery> {
  inBounds(tx: number, ty: number): boolean;
  isSolid(tx: number, ty: number): boolean;
}

/** How near the roof's plane (m) a burst counts as on it (the sweep strikes a roof exactly at its height). */
const ON_ROOF = 0.05;
/** How far off a roof (m) an area pours to its open edge; farther in, it is lost up there. */
export const POUR_REACH = 6;
/** How far past the roof's edge (m) the poured area starts: on the open ground, not under the eaves. */
const POUR_GAP = 0.35;

/** The segment from (x0, y0, z0) to (x1, y1, z1) passes through a roof: it crosses the roof's plane over a covered tile. */
export function roofBetween(map: RoofQuery, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  if (!map.isCovered) return false;
  const r = COVERED_ROOF_HEIGHT;
  if ((z0 - r) * (z1 - r) >= 0) return false;
  const f = (r - z0) / (z1 - z0);
  return map.isCovered(Math.floor(x0 + (x1 - x0) * f), Math.floor(y0 + (y1 - y0) * f));
}

/** Something at (x, y), `z` up, is on a roof: at the roof's height or over it, over a covered tile. */
export const onRoof = (map: RoofQuery, x: number, y: number, z: number): boolean =>
  !!map.isCovered && z >= COVERED_ROOF_HEIGHT - ON_ROOF && map.isCovered(Math.floor(x), Math.floor(y));

/** A point (x, y) of a covered tile is under a roof. */
export const underRoof = (map: RoofQuery, x: number, y: number): boolean => !!map.isCovered && map.isCovered(Math.floor(x), Math.floor(y));

/**
 * Where something that came down on a roof at (x, y) pours off it: a point just past the nearest edge of open ground
 * (a floor tile neither solid nor covered) within POUR_REACH, the nearest first (ties: the first in tile order) —
 * or null: no open ground near (it is lost up there).
 */
export function pourOff(map: PourMap, x: number, y: number): { x: number; y: number } | null {
  const reach = Math.ceil(POUR_REACH);
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best: { x: number; y: number } | null = null;
  let bestD = POUR_REACH;
  for (let ty = cy - reach; ty <= cy + reach; ty++) {
    for (let tx = cx - reach; tx <= cx + reach; tx++) {
      if (!map.inBounds(tx, ty) || map.isSolid(tx, ty) || map.isCovered(tx, ty)) continue;
      // The tile's nearest point to (x, y), then a little further in (off the eaves).
      const px = Math.min(tx + 1, Math.max(tx, x));
      const py = Math.min(ty + 1, Math.max(ty, y));
      const d = smath.hypot(px - x, py - y);
      if (d >= bestD) continue;
      const k = d > 1e-9 ? POUR_GAP / d : 0;
      best = { x: Math.min(tx + 1 - 1e-3, Math.max(tx + 1e-3, px + (px - x) * k)), y: Math.min(ty + 1 - 1e-3, Math.max(ty + 1e-3, py + (py - y) * k)) };
      bestD = d;
    }
  }
  return best;
}

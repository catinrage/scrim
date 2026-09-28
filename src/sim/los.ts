/**
 * Line of sight (PLAN §3 "Line of sight", §4 grenades and bots). Two rules:
 *
 * - **Sight** (`lineOfSight`, `tilesClear`): the sandbox rule — every solid,
 *   whatever its height, blocks sight exactly as it blocks bullets (PLAN §3
 *   "Scale"), so a bot only ever "sees" what it could shoot, and the fog of
 *   war's occlusion rows agree. Dense smoke blocks it too.
 * - **Blasts and flashes** (`clearLine`): a 3D segment through the tile
 *   height field. A tile stops it only where the segment passes below the
 *   tile's top, so a grenade sitting on a crate reaches over the crate block,
 *   and a crate between a floor blast and a chest shields it.
 *
 * Both follow the hitscan corner rule: a line through the exact point where
 * two tiles meet is blocked if either side (or the diagonal) blocks.
 *
 * Smoke: a cloud whose density is at least SMOKE_BLOCKS_SIGHT hides what lies
 * more than SMOKE_SEE_DEPTH into it along the line (two soldiers standing
 * close together inside a cloud still see each other). Sizes come from
 * `smokeExtent()` so the renderer's fog and the sim agree. Holes bullets and
 * blasts carved through a cloud (sim/smoke-carve.ts) are not dense: only
 * the dense stretches of the line count toward that depth.
 */
import { traceTiles, type TileQuery } from "./hitscan";
import { SMOKE_BLOCKS_SIGHT, smokeExtent, type SmokeExtent } from "./smoke";
import { DENSE_END, DENSE_START, denseSpans } from "./smoke-carve";
import type { SmokeCloud } from "./state";

/** Metres of dense smoke a line of sight can cross before it is blocked. */
export const SMOKE_SEE_DEPTH = 0.75;

/** What `clearLine` needs from the map. */
export interface HeightQuery {
  inBounds(tx: number, ty: number): boolean;
  heightAt(tx: number, ty: number): number;
}

const Z_EPS = 1e-9;
const extent: SmokeExtent = { radius: 0, density: 0 };

/** No solid tile on the floor-plane segment from a to b (the sandbox sight rule). */
export function tilesClear(map: TileQuery, ax: number, ay: number, bx: number, by: number): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-9) return !map.isSolid(Math.floor(ax), Math.floor(ay));
  return traceTiles(map, ax, ay, (bx - ax) / len, (by - ay) / len, len) === null;
}

/** Length (m) of the segment a–b inside a cloud of the given radius (its current one by default). */
export function smokeChord(c: Readonly<SmokeCloud>, ax: number, ay: number, bx: number, by: number, radius = smokeExtent(c).radius): number {
  const len = Math.hypot(bx - ax, by - ay);
  if (radius <= 0 || len < 1e-12) return 0;
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  const fx = ax - c.x;
  const fy = ay - c.y;
  const b = fx * ux + fy * uy;
  const disc = b * b - (fx * fx + fy * fy - radius * radius);
  if (disc <= 0) return 0;
  const s = Math.sqrt(disc);
  return Math.max(0, Math.min(len, -b + s) - Math.max(0, -b - s));
}

/** No dense cloud hides b from a (holes bullets and blasts carved through a cloud let sight through). */
export function smokeClear(smokes: readonly SmokeCloud[], ax: number, ay: number, bx: number, by: number): boolean {
  for (const c of smokes) {
    smokeExtent(c, extent);
    if (extent.density < SMOKE_BLOCKS_SIGHT) continue;
    const dense = c.carves.length > 0 ? denseLength(c, ax, ay, bx, by) : smokeChord(c, ax, ay, bx, by, extent.radius);
    if (dense > SMOKE_SEE_DEPTH) return false;
  }
  return true;
}

/** Metres of the segment a–b in dense smoke of this cloud, its carved holes left out (0 for a thin cloud). */
export function denseLength(c: Readonly<SmokeCloud>, ax: number, ay: number, bx: number, by: number): number {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-12) return 0;
  const n = denseSpans(c, ax, ay, (bx - ax) / len, (by - ay) / len, len);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += DENSE_END[i]! - DENSE_START[i]!;
  return sum;
}

/**
 * How far along the ray from (ox, oy) in the unit direction (dx, dy) this
 * cloud lets the eye see the floor (Infinity: it hides nothing): where the
 * dense smoke crossed, holes left out, reaches SMOKE_SEE_DEPTH. A segment of
 * length len is clear of the cloud exactly when len <= the reach — the eye
 * row's rule (client/sight.ts, the GPU) and `smokeClear`'s agree.
 */
export function smokeSeeReach(c: Readonly<SmokeCloud>, ox: number, oy: number, dx: number, dy: number, max: number): number {
  const n = denseSpans(c, ox, oy, dx, dy, max);
  let seen = 0;
  for (let i = 0; i < n; i++) {
    const span = DENSE_END[i]! - DENSE_START[i]!;
    if (seen + span > SMOKE_SEE_DEPTH) return DENSE_START[i]! + (SMOKE_SEE_DEPTH - seen);
    seen += span;
  }
  return Infinity;
}

/** Sight between two floor points: no solid tile and no dense smoke in between. */
export function lineOfSight(map: TileQuery, smokes: readonly SmokeCloud[], ax: number, ay: number, bx: number, by: number): boolean {
  return tilesClear(map, ax, ay, bx, by) && smokeClear(smokes, ax, ay, bx, by);
}

/**
 * A 3D segment from (ax, ay, az) to (bx, by, bz) passes above every tile it
 * crosses (outside the map always blocks). Heights in metres above the floor.
 */
export function clearLine(map: HeightQuery, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-9) {
    const tx = Math.floor(ax);
    const ty = Math.floor(ay);
    return map.inBounds(tx, ty) && Math.min(az, bz) >= map.heightAt(tx, ty) - Z_EPS;
  }
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  const below: TileQuery = {
    isSolid(tx, ty) {
      if (!map.inBounds(tx, ty)) return true;
      const h = map.heightAt(tx, ty);
      if (h <= 0) return false;
      const [t0, t1] = cellSpan(ax, ay, ux, uy, len, tx, ty);
      const z0 = az + ((bz - az) * t0) / len;
      const z1 = az + ((bz - az) * t1) / len;
      return Math.min(z0, z1) < h - Z_EPS;
    },
  };
  return traceTiles(below, ax, ay, ux, uy, len) === null;
}

/** Where along the ray (clamped to [0, len]) it is inside tile (tx, ty); a corner touch is a single point. */
function cellSpan(ax: number, ay: number, ux: number, uy: number, len: number, tx: number, ty: number): [number, number] {
  let t0 = 0;
  let t1 = len;
  if (Math.abs(ux) > 1e-12) {
    const a = (tx - ax) / ux;
    const b = (tx + 1 - ax) / ux;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(uy) > 1e-12) {
    const a = (ty - ay) / uy;
    const b = (ty + 1 - ay) / uy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t0 > t1) {
    const mid = Math.min(len, Math.max(0, (t0 + t1) / 2));
    return [mid, mid];
  }
  return [t0, t1];
}

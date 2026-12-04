/**
 * Line of sight (PLAN §3 "Scale" and "Line of sight", §4 grenades and bots),
 * built on the one 2.5D line rule (`traceLine`, sim/hitscan.ts): a line is
 * blocked by a solid tile only where its height at that tile is below the
 * tile's top, and outside the map always.
 *
 * - **Sight** (`lineOfSight`): the line between two points at given heights,
 *   plus smoke. Soldiers see each other eye to eye (`soldiersSee`: EYE_HEIGHT
 *   at both ends, so seeing is mutual): over crates, sandbags and low walls,
 *   never through walls or tall blocks — as bullets fly (level at chest
 *   height). The fog of war asks from the eye (EYE_HEIGHT) to a point at its
 *   own height (client/visibility.ts): the floor just behind a low wall is
 *   in its shadow. At the floor (both heights 0, the default) every solid
 *   blocks.
 * - **Blasts, flashes and sound** (`clearLine`): the same line without smoke.
 *   A grenade on the floor behind a crate is shielded from a torso on the far
 *   side; one sitting on the crate reaches over it.
 * - **Reach** (`tilesClear`): along the floor, so every solid blocks (a hand
 *   reaching for a weapon on the floor); tiles only.
 *
 * Thin posts (a palm's trunk, a floodlight's pole: `GameMap.stems`) follow
 * the same rule for sight and blasts: taller than any line, they stop it.
 *
 * Every one follows the hitscan corner rule: a line through the exact point
 * where two tiles meet is blocked if either side (or the diagonal) blocks it.
 *
 * Smoke: a cloud whose density is at least SMOKE_BLOCKS_SIGHT hides what lies
 * more than SMOKE_SEE_DEPTH into it along the line (two soldiers standing
 * close together inside a cloud still see each other). Sizes come from
 * `smokeExtent()` so the renderer's fog and the sim agree. Holes bullets and
 * blasts carved through a cloud (sim/smoke-carve.ts) are not dense, nor is
 * its disc where the cloud does not reach (past a wall: its flood,
 * sim/areas/flood.ts): only the dense stretches of the line count toward
 * that depth.
 */
import * as smath from "../core/smath";
import { SMOKE_AREA } from "./content/areas";
import { linePostsOf, TILES_ONLY, traceLine, type HeightQuery, type LineBlockers, type LinePost } from "./hitscan";
import { roofBetween } from "./roofs";
import { SMOKE_BLOCKS_SIGHT, smokeExtent, type SmokeExtent } from "./smoke";
import { DENSE_END, DENSE_START, denseSpans } from "./smoke-carve";
import type { SmokeCloud } from "./state";
import { EYE_HEIGHT } from "./types";

export type { HeightQuery } from "./hitscan";

/** Metres of dense smoke a line of sight can cross before it is blocked (the smoke area's, content/areas.ts). */
export const SMOKE_SEE_DEPTH = SMOKE_AREA.sight.depth;

const Z_EPS = 1e-9;
const extent: SmokeExtent = { radius: 0, density: 0 };

/** No solid tile on the segment from a to b along the floor, where every solid blocks (reach: a pickup; tiles only). */
export function tilesClear(map: HeightQuery, ax: number, ay: number, bx: number, by: number): boolean {
  return clearLine(map, ax, ay, 0, bx, by, 0, TILES_ONLY);
}

/** Length (m) of the segment a–b inside a cloud of the given radius (its current one by default). */
export function smokeChord(c: Readonly<SmokeCloud>, ax: number, ay: number, bx: number, by: number, radius = smokeExtent(c).radius): number {
  const len = smath.hypot(bx - ax, by - ay);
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
    // Its holes and where it does not reach (a wall between: sim/areas/flood.ts) are not dense.
    const dense = c.carves.length > 0 || c.flood ? denseLength(c, ax, ay, bx, by) : smokeChord(c, ax, ay, bx, by, extent.radius);
    if (dense > SMOKE_SEE_DEPTH) return false;
  }
  return true;
}

/** Metres of the segment a–b in dense smoke of this cloud, its carved holes left out (0 for a thin cloud). */
export function denseLength(c: Readonly<SmokeCloud>, ax: number, ay: number, bx: number, by: number): number {
  const len = smath.hypot(bx - ax, by - ay);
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

/**
 * Sight from (ax, ay), `az` above the floor, to (bx, by) at `bz`: the line
 * rule (`clearLine`) and no dense smoke in between. Both heights default to
 * the floor, where every solid blocks.
 */
export function lineOfSight(map: HeightQuery, smokes: readonly SmokeCloud[], ax: number, ay: number, bx: number, by: number, az = 0, bz = 0, blockers?: LineBlockers): boolean {
  return clearLine(map, ax, ay, az, bx, by, bz, undefined, blockers) && smokeClear(smokes, ax, ay, bx, by);
}

/**
 * Two soldiers see each other (bots, and the fog of war's bodies): eye to
 * eye — each at its own eye height (EYE_HEIGHT standing, lower crouched:
 * sim/stance.ts `eyeHeight`), so it is mutual — over low solids, not through
 * walls, tall blocks or dense smoke. A crouched soldier's eye (0.75 m) is
 * under a low wall's top (0.95 m): pressed against one he sees nothing beyond
 * it and is not seen (crouch cover); further back the line decides.
 */
export function soldiersSee(
  map: HeightQuery,
  smokes: readonly SmokeCloud[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  aEye: number = EYE_HEIGHT,
  bEye: number = EYE_HEIGHT,
  blockers?: LineBlockers,
): boolean {
  return lineOfSight(map, smokes, ax, ay, bx, by, aEye, bEye, blockers);
}

/**
 * A 3D segment from (ax, ay, az) to (bx, by, bz) is clear: it passes above
 * every tile it crosses, every solid post (`stems`: the map's own by default;
 * TILES_ONLY for tiles alone), covered roofs on sloped lines, and optional
 * solid world OBB `blockers` — the line rule, `traceLine`; outside the map
 * always blocks. Heights in metres above the floor.
 */
export function clearLine(
  map: HeightQuery,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  stems: readonly LinePost[] = linePostsOf(map),
  blockers?: LineBlockers,
): boolean {
  const len = smath.hypot(bx - ax, by - ay);
  if (len < 1e-9) {
    const tx = Math.floor(ax);
    const ty = Math.floor(ay);
    const lo = Math.min(az, bz);
    const hi = Math.max(az, bz);
    if ((map.inBounds && !map.inBounds(tx, ty)) || lo < map.heightAt(tx, ty) - Z_EPS) return false;
    if (roofBetween(map, ax, ay, az, bx, by, bz)) return false;
    for (const p of stems) if ((ax - p.x) * (ax - p.x) + (ay - p.y) * (ay - p.y) < p.radius * p.radius && lo < p.top - Z_EPS) return false;
    return !blockers || !blockers.at(ax, ay, lo, hi);
  }
  return traceLine(map, ax, ay, az, (bx - ax) / len, (by - ay) / len, (bz - az) / len, len, stems, blockers) === null;
}

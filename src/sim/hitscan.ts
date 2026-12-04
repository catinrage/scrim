/**
 * Lines through the tile grid (PLAN §3 "Scale", §4 "Hitscan").
 *
 * **The one 2.5D line rule** (`traceLine`): a line — a bullet, a blade, a
 * line of sight, a blast — is blocked by a solid tile only where the line's
 * height inside that tile is below the tile's top; outside the map always
 * blocks. So bullets, which fly level at chest height (AIM_HEIGHT 1.2 m), pass
 * over crates, sandbags and low walls (0.95 m) and stop at walls (2.2 m) and
 * tall blocks (3 m); a line that comes down into a low block meets its top.
 * sim/los.ts builds sight and blasts on it; movement is not a line (every
 * solid blocks a body: sim/collision.ts).
 *
 * `traceTiles` is the DDA underneath: the first tile a query calls solid.
 * Corner rule: a ray through the exact point where two tiles meet diagonally
 * is blocked if either tile beside that point (or the diagonal one) blocks,
 * so nothing slips between two blocks that touch only at a corner.
 *
 * `traceRay` fires a bullet: the line, then the nearest body (circles) in
 * front of what stopped it. Pure functions: the weapon code turns results
 * into events.
 */
import * as smath from "../core/smath";
import type { BodyKind } from "./events";
import { COVERED_ROOF_HEIGHT, type Surface } from "./map-types";
import { roofCrossing } from "./roofs";
import { AIM_HEIGHT } from "./types";
import type { BodyStep } from "./world/entity";
import { rayObb, type Obb, type Span } from "./world/obb";
import { stepTarget } from "./world/steps";

export interface TileQuery {
  isSolid(tx: number, ty: number): boolean;
}

/**
 * A thin upright post every line meets under the same rule as a tile (a
 * palm's trunk, a floodlight's pole: `GameMap.stems`): a circle standing from
 * the floor to `top`; a line crossing it below the top stops at its side.
 */
export interface LinePost {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly top: number;
  readonly surface: Surface;
}

/** What the line rule needs from a map: each tile's top (0 = open floor), solid posts, and covered roofs. */
export interface HeightQuery {
  heightAt(tx: number, ty: number): number;
  /** Outside it every line is blocked, however high (absent: `heightAt` alone decides). */
  inBounds?(tx: number, ty: number): boolean;
  /** Thin posts lines meet as well (absent: tiles only). */
  readonly stems?: readonly LinePost[];
  /** All solid posts (stems + finite-top props) lines meet by default (absent: falls back to `stems`). */
  readonly linePosts?: readonly LinePost[];
  /** Covered tiles carry a roof at COVERED_ROOF_HEIGHT (absent: no roofs). */
  isCovered?(tx: number, ty: number): boolean;
}

/** No posts: a line through the tiles only (reach along the floor, sound). */
export const TILES_ONLY: readonly LinePost[] = [];

/** The posts a 2.5D line meets on `map`: all solid props + stems (`linePosts`), falling back to `stems` or none. */
export const linePostsOf = (map: HeightQuery): readonly LinePost[] => map.linePosts ?? map.stems ?? TILES_ONLY;

/** Solid 2.5D OBB blockers to include in a line trace (created by sim/world/blockers.ts `lineBlockers`). */
export interface LineBlockers {
  /** The first solid OBB hull the 2.5D line passes below the top of within `[0, maxDist)`, or null. */
  ray(x0: number, y0: number, z0: number, dx: number, dy: number, rise: number, maxDist: number): LineHit | null;
  /** True when a vertical segment at `(x, y)` spanning `[zLo, zHi]` hits a solid OBB hull. */
  at(x: number, y: number, zLo: number, zHi: number): boolean;
}

/** Where a ray met a solid tile: distance, point, the tile, and the face normal (pointing out of it). */
export interface TileHit {
  t: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

/** Where a line met a solid: on a face (`nz` 0, the face normal in nx, ny) or, coming down into it, on its top (`nz` 1). */
export interface LineHit extends TileHit {
  /** Height of the line there (m): below the top on a face, the top itself on a top. */
  z: number;
  nz: number;
  /** The thin post it met instead of a tile (tx, ty: the tile under the point). */
  post?: LinePost;
  /** True when the line met a covered tile's roof (COVERED_ROOF_HEIGHT), not the tile's own solid. */
  roof?: boolean;
}

/** A body a bullet can hit. */
export interface Target {
  /** A soldier, a dummy, or (appended, Phase 5) any other entity kind that is a body now (a mine: its `band`; Phase 8: a vehicle's hull, a wreck). */
  readonly kind: BodyKind | (string & {});
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** How far down it is (sim/stance.ts: a soldier's `crouch`; absent: standing): where a round and a blade aim on it. */
  readonly crouch?: number;
  // appended (Phase 5: mines and tripwires are bodies a round can strike)
  /**
   * A body that fills only a band of heights (m above the floor: a mine in the dirt, a box on a wall), not a
   * soldier's floor-to-top: a line meets it only where its height is within the band — a level round at the chest
   * passes over a mine; one aimed down at it (`Command.aimZ`) strikes it. Never the aim of chest to chest.
   */
  readonly band?: { readonly z0: number; readonly z1: number };
  // appended (Phase 8: the vehicles)
  /** A box, not a circle (a hull, a wreck): `r` its half length along `angle`, `hw` its half width. */
  readonly box?: { readonly angle: number; readonly hw: number };
  /** The height its band starts at (m): a gunner standing in a hull's ring (absent: the floor). */
  readonly lift?: number;
  /** The top of its band (m) for a body without a stance (a hull: its height; absent: its stance's top). */
  readonly top?: number;
  // appended (lag compensation: sim/rewind.ts)
  /**
   * How far the body has come since it stood here (m): it is judged where its shooter saw it, a few ticks ago, and
   * what strikes it lands on it as it stands now — this far on. Absent: it is here now.
   */
  readonly dx?: number;
  readonly dy?: number;
  // appended (a car's low bonnet and bed: sim/world/steps.ts)
  /** A box whose top steps along its length (`BodyShape.steps`): each stretch is met only below its own top. */
  readonly steps?: readonly BodyStep[];
}

const span: Span = { enter: 0, exit: 0 };
const boxOf: Obb = { x: 0, y: 0, angle: 0, hl: 0, hw: 0 };

/**
 * Where the unit ray from (x0, y0) along (dx, dy) enters body `b` in plan — its circle, or its box — 0 when it starts
 * inside, null when it misses; and where it leaves it (`exit`, a box's: the far side), into `out` when given.
 */
export function rayTarget(x0: number, y0: number, dx: number, dy: number, b: Target, out?: Span): number | null {
  if (!b.box) {
    const t = rayCircle(x0, y0, dx, dy, b.x, b.y, b.r);
    if (t !== null && out) {
      const fx = x0 - b.x;
      const fy = y0 - b.y;
      const along = fx * dx + fy * dy;
      out.enter = t;
      out.exit = -along + Math.sqrt(Math.max(0, along * along - (fx * fx + fy * fy - b.r * b.r)));
    }
    return t;
  }
  boxOf.x = b.x;
  boxOf.y = b.y;
  boxOf.angle = b.box.angle;
  boxOf.hl = b.r;
  boxOf.hw = b.box.hw;
  if (!rayObb(boxOf, x0, y0, dx, dy, span)) return null;
  if (out) {
    out.enter = span.enter;
    out.exit = span.exit;
  }
  return span.enter;
}

/**
 * Where the unit ray from (x0, y0) along (dx, dy) first enters, in plan, a step of stepped box `b` at least `z` tall
 * (a level line at `z` passes over the lower ones), or null: it passes over them all, or misses the box.
 */
export function rayStepsAt(x0: number, y0: number, dx: number, dy: number, b: Target, z: number): number | null {
  let best: number | null = null;
  for (const s of b.steps!) {
    if (s.z1 < z) continue;
    const t = rayTarget(x0, y0, dx, dy, stepTarget(b, s));
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** Whether a level line at height `z` passes within body `b`'s band of heights (bodies without one: always). */
export const levelMeets = (b: Target, z: number): boolean => (b.lift === undefined || z >= b.lift) && (b.top === undefined || z <= b.top);

export interface RayResult {
  /** What stopped it: a solid, a body, or the end of its range (it falls to the floor). */
  end: "wall" | "floor" | "body";
  /** Distance travelled (m) and the end point. */
  t: number;
  x: number;
  y: number;
  wall: LineHit | null;
  target: Target | null;
}

export interface NearMiss {
  id: number;
  /** Closest point of the bullet's path to the body, and how close it came (m). */
  x: number;
  y: number;
  distance: number;
}

/** Ties closer than this are treated as passing exactly through a tile corner. */
const CORNER_EPS = 1e-9;
/** A line this close to a tile's top (m) grazes it: it passes. */
const Z_EPS = 1e-9;

/**
 * Walk the grid from (x0, y0) along the unit direction (dx, dy). Returns the
 * first solid within `maxDist`, or null. Starting inside a solid hits at t = 0.
 */
export function traceTiles(map: TileQuery, x0: number, y0: number, dx: number, dy: number, maxDist: number): TileHit | null {
  let tx = Math.floor(x0);
  let ty = Math.floor(y0);
  if (map.isSolid(tx, ty)) {
    const alongX = Math.abs(dx) >= Math.abs(dy);
    return { t: 0, x: x0, y: y0, tx, ty, nx: alongX ? -Math.sign(dx) || 0 : 0, ny: alongX ? 0 : -Math.sign(dy) || 0 };
  }
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const deltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const deltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  let maxX = stepX > 0 ? (tx + 1 - x0) / dx : stepX < 0 ? (x0 - tx) / -dx : Infinity;
  let maxY = stepY > 0 ? (ty + 1 - y0) / dy : stepY < 0 ? (y0 - ty) / -dy : Infinity;
  const hit = (t: number, htx: number, hty: number, nx: number, ny: number): TileHit => ({
    t,
    x: x0 + dx * t,
    y: y0 + dy * t,
    tx: htx,
    ty: hty,
    nx,
    ny,
  });
  // Every step crosses one grid line; this many always reach maxDist.
  const limit = Math.ceil(maxDist * 2) + 4;
  for (let i = 0; i < limit; i++) {
    if (maxX < maxY - CORNER_EPS) {
      if (maxX > maxDist) return null;
      tx += stepX;
      if (map.isSolid(tx, ty)) return hit(maxX, tx, ty, -stepX, 0);
      maxX += deltaX;
    } else if (maxY < maxX - CORNER_EPS) {
      if (maxY > maxDist) return null;
      ty += stepY;
      if (map.isSolid(tx, ty)) return hit(maxY, tx, ty, 0, -stepY);
      maxY += deltaY;
    } else {
      // Exactly through a corner: blocked if either side tile (or the diagonal one) is solid.
      const t = maxX;
      if (t > maxDist) return null;
      const sideX = map.isSolid(tx + stepX, ty);
      const sideY = map.isSolid(tx, ty + stepY);
      if (sideX && !sideY) return hit(t, tx + stepX, ty, -stepX, 0);
      if (sideY && !sideX) return hit(t, tx, ty + stepY, 0, -stepY);
      if (sideX || sideY || map.isSolid(tx + stepX, ty + stepY)) {
        // An inside corner (both sides) or the tip of a block: the normal points back along the diagonal.
        const n = Math.SQRT1_2;
        return hit(t, tx + stepX, sideX ? ty : ty + stepY, -stepX * n, -stepY * n);
      }
      tx += stepX;
      ty += stepY;
      maxX += deltaX;
      maxY += deltaY;
    }
  }
  return null;
}

/** Distance along the unit ray to where it enters the circle, 0 if it starts inside, null if it misses. */
export function rayCircle(x0: number, y0: number, dx: number, dy: number, cx: number, cy: number, r: number): number | null {
  const fx = x0 - cx;
  const fy = y0 - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  const b = fx * dx + fy * dy;
  if (b >= 0) return null;
  const disc = b * b - c;
  if (disc < 0) return null;
  return -b - Math.sqrt(disc);
}

/** The line `traceLine` is walking (scratch: set before each walk, never re-entered). */
const line = { map: null as HeightQuery | null, x0: 0, y0: 0, z0: 0, dx: 0, dy: 0, rise: 0, len: 0 };

/** The line rule as a tile query: the line passes below this tile's top somewhere inside it (off the map: always). */
const underTop: TileQuery = {
  isSolid(tx, ty) {
    const map = line.map!;
    if (map.inBounds && !map.inBounds(tx, ty)) return true;
    const h = map.heightAt(tx, ty);
    if (h <= 0) return false;
    return lowestIn(tx, ty) < h - Z_EPS;
  },
};

/** The line's lowest height inside tile (tx, ty), within [0, len] along it; a corner it only touches counts as that point. */
function lowestIn(tx: number, ty: number): number {
  const { x0, y0, z0, dx, dy, rise, len } = line;
  if (rise === 0) return z0;
  let t0 = 0;
  let t1 = len;
  if (Math.abs(dx) > 1e-12) {
    const a = (tx - x0) / dx;
    const b = (tx + 1 - x0) / dx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(dy) > 1e-12) {
    const a = (ty - y0) / dy;
    const b = (ty + 1 - y0) / dy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t0 > t1) t0 = t1 = Math.min(len, Math.max(0, (t0 + t1) / 2));
  return z0 + rise * (rise < 0 ? t1 : t0);
}

/**
 * The one line rule. Walk from (x0, y0), `z0` above the floor, along the unit
 * floor direction (dx, dy), climbing `rise` metres per metre along the floor
 * (0: level, as bullets fly), for `maxDist` metres along the floor. Returns
 * the first solid whose top the line passes below (on its face, or on its top
 * where a falling line comes down into it), or null. `stems` (the map's solid
 * posts by default; TILES_ONLY for none), covered roofs on sloped lines, and
 * optional solid world OBB `blockers` (vehicles, wrecks, solid buildings)
 * follow the same rule.
 */
export function traceLine(
  map: HeightQuery,
  x0: number,
  y0: number,
  z0: number,
  dx: number,
  dy: number,
  rise: number,
  maxDist: number,
  stems: readonly LinePost[] = linePostsOf(map),
  blockers?: LineBlockers,
): LineHit | null {
  let best = traceTileLine(map, x0, y0, z0, dx, dy, rise, maxDist);
  let limit = best ? best.t : maxDist;
  if (rise !== 0 && map.isCovered) {
    const rt = roofCrossing(map, x0, y0, z0, dx, dy, rise, limit);
    if (rt >= 0 && (best === null || rt < best.t)) {
      const rx = x0 + dx * rt;
      const ry = y0 + dy * rt;
      best = { t: rt, x: rx, y: ry, tx: Math.floor(rx), ty: Math.floor(ry), nx: 0, ny: 0, z: COVERED_ROOF_HEIGHT, nz: rise < 0 ? 1 : -1, roof: true };
      limit = rt;
    }
  }
  if (stems.length > 0) {
    const post = postLine(stems, x0, y0, z0, dx, dy, rise, limit);
    if (post) {
      best = post;
      limit = post.t;
    }
  }
  if (blockers) {
    const box = blockers.ray(x0, y0, z0, dx, dy, rise, limit);
    if (box) best = box;
  }
  return best;
}

/**
 * The first post the line passes below the top of, nearer than `maxDist`, or
 * null. A line starting inside a post meets it at once (so sight both ways
 * agrees; nothing that casts a line stands inside a post in play).
 */
function postLine(stems: readonly LinePost[], x0: number, y0: number, z0: number, dx: number, dy: number, rise: number, maxDist: number): LineHit | null {
  let best: LineHit | null = null;
  let bestT = maxDist;
  for (const p of stems) {
    const fx = x0 - p.x;
    const fy = y0 - p.y;
    const c = fx * fx + fy * fy - p.radius * p.radius;
    const b = fx * dx + fy * dy;
    if (c > 0 && b >= 0) continue;
    const disc = b * b - c;
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const enter = Math.max(0, -b - sq);
    if (enter >= bestT) continue;
    const exit = Math.min(-b + sq, maxDist);
    const zIn = z0 + rise * enter;
    let t = enter;
    let nz = 0;
    if (zIn >= p.top - Z_EPS) {
      // In above its top: blocked only where a falling line comes down onto it inside.
      if (rise >= 0 || z0 + rise * exit >= p.top - Z_EPS) continue;
      t = (p.top - z0) / rise;
      nz = 1;
    }
    if (t >= bestT) continue;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    const out = smath.hypot(x - p.x, y - p.y);
    const nx = nz ? 0 : out > 1e-12 ? (x - p.x) / out : -dx;
    const ny = nz ? 0 : out > 1e-12 ? (y - p.y) / out : -dy;
    best = { t, x, y, tx: Math.floor(x), ty: Math.floor(y), nx, ny, z: nz ? p.top : zIn, nz, post: p };
    bestT = t;
  }
  return best;
}

/** The line rule through the tiles alone. */
function traceTileLine(map: HeightQuery, x0: number, y0: number, z0: number, dx: number, dy: number, rise: number, maxDist: number): LineHit | null {
  line.map = map;
  line.x0 = x0;
  line.y0 = y0;
  line.z0 = z0;
  line.dx = dx;
  line.dy = dy;
  line.rise = rise;
  line.len = maxDist;
  const hit = traceTiles(underTop, x0, y0, dx, dy, maxDist);
  line.map = null;
  if (!hit) return null;
  const z = z0 + rise * hit.t;
  const inside = !map.inBounds || map.inBounds(hit.tx, hit.ty);
  const top = inside ? map.heightAt(hit.tx, hit.ty) : Infinity;
  if (rise < 0 && z >= top - Z_EPS) {
    // It came in above the top and down into the tile: it meets the top.
    const t = (top - z0) / rise;
    return { t, x: x0 + dx * t, y: y0 + dy * t, tx: hit.tx, ty: hit.ty, nx: 0, ny: 0, z: top, nz: 1 };
  }
  return { ...hit, z, nz: 0 };
}

/**
 * Fire one bullet, level at height `z` (chest height): the first solid it
 * cannot pass over, then the nearest body in front of that; otherwise it ends
 * at `range`.
 */
export function traceRay(map: HeightQuery, targets: readonly Target[], x0: number, y0: number, angle: number, range: number, z = AIM_HEIGHT): RayResult {
  const dx = smath.cos(angle);
  const dy = smath.sin(angle);
  const wall = traceLine(map, x0, y0, z, dx, dy, 0, range);
  let best = wall ? wall.t : range;
  let target: Target | null = null;
  for (const b of targets) {
    // A body in a band of heights (a mine; a gunner up in a hull's ring, a hull) is met only by a line at a height inside it.
    if (b.band && (z < b.band.z0 || z > b.band.z1)) continue;
    if ((b.lift !== undefined || b.top !== undefined) && !levelMeets(b, z)) continue;
    // (A box whose top steps along it — a car's low bonnet — at the first of its steps the line is below the top of.)
    const t = b.steps ? rayStepsAt(x0, y0, dx, dy, b, z) : b.box ? rayTarget(x0, y0, dx, dy, b) : rayCircle(x0, y0, dx, dy, b.x, b.y, b.r);
    if (t !== null && t < best) {
      best = t;
      target = b;
    }
  }
  const end = target ? "body" : wall ? "wall" : "floor";
  return { end, t: best, x: x0 + dx * best, y: y0 + dy * best, wall: target ? null : wall, target };
}

/**
 * Bodies the bullet's path (from (x0, y0) along `angle` for `length` m)
 * passed within `radius` of their centre, with the closest point.
 */
export function nearMisses(targets: readonly Target[], x0: number, y0: number, angle: number, length: number, radius: number): NearMiss[] {
  const dx = smath.cos(angle);
  const dy = smath.sin(angle);
  const out: NearMiss[] = [];
  for (const b of targets) {
    const along = (b.x - x0) * dx + (b.y - y0) * dy;
    if (along <= 0 || along >= length) continue;
    const px = x0 + dx * along;
    const py = y0 + dy * along;
    const distance = smath.hypot(b.x - px, b.y - py);
    if (distance < radius) out.push({ id: b.id, x: px, y: py, distance });
  }
  return out;
}

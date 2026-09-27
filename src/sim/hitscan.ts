/**
 * Instant bullets (PLAN §4 "Hitscan"): a ray walks the tile grid (DDA) until
 * a solid stops it — every solid height blocks bullets in the sandbox — then
 * the bodies in front of that wall are tested as circles, and the nearest one
 * takes the bullet. Pure functions: the weapon code turns results into events.
 *
 * Corner rule: a ray through the exact point where two tiles meet diagonally
 * is blocked if either tile beside that point is solid, so bullets never slip
 * between two blocks that touch only at a corner.
 */
import type { BodyKind } from "./events";

export interface TileQuery {
  isSolid(tx: number, ty: number): boolean;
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

/** A body a bullet can hit. */
export interface Target {
  readonly kind: BodyKind;
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface RayResult {
  /** What stopped it: a solid, a body, or the end of its range (it falls to the floor). */
  end: "wall" | "floor" | "body";
  /** Distance travelled (m) and the end point. */
  t: number;
  x: number;
  y: number;
  wall: TileHit | null;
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

/** Fire one ray: walls first, then the nearest body in front of the wall; otherwise it ends at `range`. */
export function traceRay(map: TileQuery, targets: readonly Target[], x0: number, y0: number, angle: number, range: number): RayResult {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const wall = traceTiles(map, x0, y0, dx, dy, range);
  let best = wall ? wall.t : range;
  let target: Target | null = null;
  for (const b of targets) {
    const t = rayCircle(x0, y0, dx, dy, b.x, b.y, b.r);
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
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const out: NearMiss[] = [];
  for (const b of targets) {
    const along = (b.x - x0) * dx + (b.y - y0) * dy;
    if (along <= 0 || along >= length) continue;
    const px = x0 + dx * along;
    const py = y0 + dy * along;
    const distance = Math.hypot(b.x - px, b.y - py);
    if (distance < radius) out.push({ id: b.id, x: px, y: py, distance });
  }
  return out;
}

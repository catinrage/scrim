/**
 * A projectile's path through the world, one straight segment (a tick's
 * flight) at a time (foundation §3.6: the ballistic and rocket motions): the
 * first thing it meets, exactly —
 *
 * - a wall: a tile it enters below the tile's top (the one 2.5D line rule,
 *   sim/hitscan.ts: a solid blocks a line only where the line is below its
 *   top), or the map's edge at any height;
 * - the ground: a solid's top or the floor, coming down onto it;
 * - a covered tile's roof, from above, or its ceiling from below; above a
 *   roof it flies on over the arcade (the one roof query: sim/roofs.ts);
 * - a post: a thin one every line meets (a palm's trunk, a pole: the map's
 *   `stems`) or a low prop (a barrel, the well, a rack, a sign: the map's
 *   `posts` with a top), its side below the top, its top from above.
 *
 * Nothing is sampled: the segment is walked tile by tile (the hitscan's
 * corner rule: nothing slips between two blocks that touch at a corner), so
 * a projectile at any speed meets what its whole tick's flight crosses. The
 * projectile is a point to the world (as a bullet is); bodies are swept
 * apart (sim/world/bodies.ts `bodiesAlong`).
 */
import * as smath from "../../core/smath";
import type { LinePost } from "../hitscan";
import type { Surface } from "../map-types";
import { NO_ROOF, ROOF_SURFACE, roofAt } from "../roofs";
import type { PhysicsMap } from "./motion-bounce";

/** What the sweep needs of a map (GameMap has it all). */
export interface SweepMap extends PhysicsMap {
  /** Thin posts every line meets (absent: none). */
  readonly stems?: readonly LinePost[];
}

export type SweepWhat = "wall" | "ground" | "roof" | "ceiling" | "post";

/** The first thing a segment meets: where along it (a fraction, 0..1), the point, the outward normal, what and its surface. */
export interface SweepHit {
  f: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  what: SweepWhat;
  surface: Surface;
}

const Z_EPS = 1e-9;
/** A tie between two crossings closer than this is a corner. */
const CORNER_EPS = 1e-12;

/** A fresh hit record (callers keep one and reuse it). A function declaration: callers may make theirs as their module loads. */
export function sweepHit(): SweepHit {
  return { f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, what: "wall", surface: "stone" };
}

/** The segment being swept (scratch: set by `sweepWorld`, never re-entered). */
const seg = { x0: 0, y0: 0, z0: 0, dx: 0, dy: 0, dz: 0 };
const post: SweepHit = sweepHit();

/** The first thing the segment from (x0, y0, z0) to (x1, y1, z1) meets in the world, into `out`; false if nothing. */
export function sweepWorld(map: SweepMap, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, out: SweepHit): boolean {
  seg.x0 = x0;
  seg.y0 = y0;
  seg.z0 = z0;
  seg.dx = x1 - x0;
  seg.dy = y1 - y0;
  seg.dz = z1 - z0;
  const tile = sweepTiles(map, out);
  const limit = tile ? out.f : 1;
  let found = tile;
  post.f = limit;
  if (map.stems && sweepPosts(map.stems, false, post)) found = true;
  if (map.posts && sweepPosts(map.posts, true, post)) found = true;
  if (found && post.f < limit) Object.assign(out, post);
  return found;
}

// ------------------------------------------------------------------ tiles

const zAt = (f: number): number => seg.z0 + seg.dz * f;

/** A tile keeps a line out at height z: off the map always, else below its top. */
const blocksAt = (map: SweepMap, tx: number, ty: number, z: number): boolean => !map.inBounds(tx, ty) || z < map.heightAt(tx, ty) - Z_EPS;

const wallSurfaceOf = (map: SweepMap, tx: number, ty: number): Surface => (map.inBounds(tx, ty) ? map.wallSurface(tx, ty) : "stone");

function hitAt(out: SweepHit, f: number, nx: number, ny: number, nz: number, what: SweepWhat, surface: Surface): true {
  out.f = f;
  out.x = seg.x0 + seg.dx * f;
  out.y = seg.y0 + seg.dy * f;
  out.z = zAt(f);
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  out.what = what;
  out.surface = surface;
  return true;
}

/** Walk the tiles along the segment; the first stop, into `out`. */
function sweepTiles(map: SweepMap, out: SweepHit): boolean {
  const { x0, y0, dx, dy } = seg;
  let tx = Math.floor(x0);
  let ty = Math.floor(y0);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const deltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const deltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  let maxX = stepX > 0 ? (tx + 1 - x0) / dx : stepX < 0 ? (tx - x0) / dx : Infinity;
  let maxY = stepY > 0 ? (ty + 1 - y0) / dy : stepY < 0 ? (ty - y0) / dy : Infinity;
  // Where it starts: already in a wall (never in play), it is stopped at once.
  if (blocksAt(map, tx, ty, zAt(0))) return hitAt(out, 0, -stepX, -stepY, 0, "wall", wallSurfaceOf(map, tx, ty));
  let enter = 0;
  // Every step crosses one grid line; this many always reach the segment's end.
  const limit = Math.ceil(Math.abs(dx) + Math.abs(dy)) + 4;
  for (let i = 0; i < limit; i++) {
    const exit = Math.min(maxX, maxY, 1);
    if (within(map, tx, ty, enter, exit, out)) return true;
    if (exit >= 1) return false;
    if (maxX < maxY - CORNER_EPS) {
      enter = maxX;
      tx += stepX;
      maxX += deltaX;
      if (blocksAt(map, tx, ty, zAt(enter))) return hitAt(out, enter, -stepX, 0, 0, "wall", wallSurfaceOf(map, tx, ty));
    } else if (maxY < maxX - CORNER_EPS) {
      enter = maxY;
      ty += stepY;
      maxY += deltaY;
      if (blocksAt(map, tx, ty, zAt(enter))) return hitAt(out, enter, 0, -stepY, 0, "wall", wallSurfaceOf(map, tx, ty));
    } else {
      // Exactly through a corner: blocked if either side tile (or the diagonal one) blocks there.
      enter = maxX;
      const z = zAt(enter);
      const sideX = blocksAt(map, tx + stepX, ty, z);
      const sideY = blocksAt(map, tx, ty + stepY, z);
      if (sideX && !sideY) return hitAt(out, enter, -stepX, 0, 0, "wall", wallSurfaceOf(map, tx + stepX, ty));
      if (sideY && !sideX) return hitAt(out, enter, 0, -stepY, 0, "wall", wallSurfaceOf(map, tx, ty + stepY));
      if (sideX || sideY || blocksAt(map, tx + stepX, ty + stepY, z)) {
        const surface = wallSurfaceOf(map, sideX ? tx + stepX : tx, sideX ? ty : ty + stepY);
        return hitAt(out, enter, -stepX * Math.SQRT1_2, -stepY * Math.SQRT1_2, 0, "wall", surface);
      }
      tx += stepX;
      ty += stepY;
      maxX += deltaX;
      maxY += deltaY;
    }
  }
  return false;
}

/**
 * Inside tile (tx, ty) between fractions f0 and f1 (it entered above any
 * solid there): coming down onto its ground (a solid's top, or the floor), or
 * through a covered tile's roof — whichever comes first.
 */
function within(map: SweepMap, tx: number, ty: number, f0: number, f1: number, out: SweepHit): boolean {
  const dz = seg.dz;
  if (dz === 0) return false;
  const ground = map.heightAt(tx, ty);
  let best = Infinity;
  let what: SweepWhat = "ground";
  if (dz < 0) {
    const f = (ground - seg.z0) / dz;
    if (f >= f0 - Z_EPS && f <= f1) {
      best = Math.max(f0, f);
      what = "ground";
    }
  }
  const roof = roofAt(map, tx, ty);
  if (roof !== NO_ROOF) {
    const f = (roof - seg.z0) / dz;
    if (f > f0 && f <= f1 && f < best) {
      best = f;
      what = dz < 0 ? "roof" : "ceiling";
    }
  }
  if (best === Infinity) return false;
  if (what === "ceiling") return hitAt(out, best, 0, 0, -1, what, ROOF_SURFACE);
  if (what === "roof") return hitAt(out, best, 0, 0, 1, what, ROOF_SURFACE);
  // A solid's top is its own material; the floor its floor's.
  hitAt(out, best, 0, 0, 1, "ground", ground > 0 ? map.wallSurface(tx, ty) : map.floorSurface(tx, ty));
  out.z = ground;
  return true;
}

// ------------------------------------------------------------------ posts

/**
 * The first post (thin stems, or `low`: props with a top) the segment meets
 * before `out.f`, into `out`: its side below its top, or its top coming down
 * onto it. One the segment starts inside of, below its top, is not met.
 */
function sweepPosts(posts: readonly (LinePost | { readonly x: number; readonly y: number; readonly r: number; readonly top: number; readonly surface: Surface })[], low: boolean, out: SweepHit): boolean {
  const { x0, y0, dx, dy, dz } = seg;
  const a = dx * dx + dy * dy;
  const minX = Math.min(x0, x0 + dx);
  const maxX = Math.max(x0, x0 + dx);
  const minY = Math.min(y0, y0 + dy);
  const maxY = Math.max(y0, y0 + dy);
  let found = false;
  for (const p of posts) {
    if (low && p.top === Infinity) continue;
    const r = "radius" in p ? p.radius : p.r;
    if (p.x + r < minX || p.x - r > maxX || p.y + r < minY || p.y - r > maxY) continue;
    const fx = x0 - p.x;
    const fy = y0 - p.y;
    const c = fx * fx + fy * fy - r * r;
    let fIn = 0;
    let fOut = 1;
    if (a < CORNER_EPS) {
      if (c > 0) continue;
    } else {
      const b = fx * dx + fy * dy;
      const disc = b * b - a * c;
      if (disc < 0) continue;
      const s = Math.sqrt(disc);
      fIn = (-b - s) / a;
      fOut = (-b + s) / a;
    }
    if (fOut < 0 || fIn >= out.f) continue;
    const outside = c > 0;
    if (outside && zAt(fIn) < p.top - Z_EPS) {
      // Its side, below its top.
      const x = x0 + dx * fIn - p.x;
      const y = y0 + dy * fIn - p.y;
      const d = smath.hypot(x, y);
      found = hitAt(out, fIn, d > 0 ? x / d : 1, d > 0 ? y / d : 0, 0, "post", p.surface);
      continue;
    }
    // Over it (or starting inside its circle above it): its top, coming down onto it while over it.
    if (dz >= 0 || p.top === Infinity) continue;
    const f = (p.top - seg.z0) / dz;
    if (f < Math.max(0, fIn) || f > fOut || f >= out.f || zAt(Math.max(0, fIn)) < p.top - Z_EPS) continue;
    found = hitAt(out, f, 0, 0, 1, "post", p.surface);
    out.z = p.top;
  }
  return found;
}

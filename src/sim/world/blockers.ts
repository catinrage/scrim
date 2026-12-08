/**
 * The world's solid boxes (the vehicles: docs/tracks/vehicles.md): entities under `LAYER.Blocker` whose body is a box
 * — a vehicle's hull, a wreck. Soldiers walk round them (sim/soldier-step.ts `bodiesNear` hands them to the move), hulls collide with
 * them (sim/vehicles/collide.ts), a soldier gets out of a hull only where there is room (`roomAt`).
 */
import * as smath from "../../core/smath";
import type { FloodBox } from "../areas/flood";
import { tileRange } from "../collision";
import type { SimContext, SimRead } from "../context";
import type { LineBlockers, LineHit } from "../hitscan";
import type { KnownEntity, KnownSoldier } from "../known";
import { SOLDIER_RADIUS } from "../types";
import { segmentEnters, type BodyHit } from "./bodies";
import { LAYER, type BodyShape, type Entity } from "./entity";
import { kindOf } from "./kind-registry";
import { circleOut, localU, localV, obb, rayObb, type Obb, type Push, type Span } from "./obb";
import { topAlong } from "./steps";

const ids: number[] = [];
const scratch = obb();
const p: Push = { nx: 0, ny: 0, depth: 0 };

/** Entity `e`'s solid non-open box body shape, or null if it is not a solid box blocker. */
export function solidShape(e: KnownEntity): BodyShape | null {
  const shape = kindOf(e).body?.(e);
  return shape && shape.shape === "box" && !shape.open ? shape : null;
}

/** Entity `e`'s solid box now, into `out` (false: it is none — not a box, or not a body now). */
export function solidBox(e: Entity, out: Obb): boolean {
  const shape = solidShape(e);
  if (!shape) return false;
  out.x = e.x;
  out.y = e.y;
  out.angle = e.angle;
  out.hl = shape.r;
  out.hw = shape.hw;
  return true;
}

/**
 * The solid boxes whose reach comes within `r` of (x, y), but `skip`'s: written into `pool` (grown as needed, its
 * boxes reused) and returned as its first n — `out` is set to them. Ids ascending. With a `walker`, the boxes that
 * stop that soldier alone as well (`EntityKindDef.bars`: a gate open to its own side).
 */
export function solidBoxesNear(ctx: SimRead, x: number, y: number, r: number, pool: Obb[], out: Obb[], skip = -1, walker?: Readonly<KnownSoldier>): Obb[] {
  out.length = 0;
  for (const id of ctx.world.near(x, y, r, LAYER.Blocker, ids)) {
    if (id === skip) continue;
    const e = ctx.world.get(id);
    if (!e) continue;
    const b = pool[out.length] ?? (pool[out.length] = obb());
    if (solidBox(e, b) || (walker !== undefined && kindOf(e).bars?.(ctx, e, walker, b) === true)) out.push(b);
  }
  return out;
}

/**
 * Is there room for a soldier's body (radius `r`) at (x, y): no solid tile, prop or solid box under it (a hull, a
 * wreck — `skip`'s left out)?
 */
export function roomAt(ctx: SimContext, x: number, y: number, r = SOLDIER_RADIUS, skip = -1): boolean {
  const map = ctx.map;
  const tx0 = Math.floor(x - r);
  const tx1 = Math.floor(x + r);
  const ty0 = Math.floor(y - r);
  const ty1 = Math.floor(y + r);
  // No room at a place that is none (a position or a radius that is no number: sim/collision.ts `tileRange`).
  if (!tileRange(tx0, tx1, ty0, ty1)) return false;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!map.isSolid(tx, ty)) continue;
      const cx = Math.min(tx + 1, Math.max(tx, x));
      const cy = Math.min(ty + 1, Math.max(ty, y));
      if (smath.hypot(x - cx, y - cy) < r) return false;
    }
  }
  for (const o of map.obstacles) if (smath.hypot(x - o.x, y - o.y) < o.r + r) return false;
  for (const id of ctx.world.near(x, y, r, LAYER.Blocker, ids)) {
    if (id === skip) continue;
    const e = ctx.world.get(id);
    if (e && solidBox(e, scratch) && circleOut(scratch, x, y, r, p)) return false;
  }
  return true;
}

/** Minimal world slice needed to test solid 2.5D OBB blockers (vehicles, wrecks, solid object buildings). */
export interface BlockerWorld {
  hasBlockers(): boolean;
  along(x0: number, y0: number, x1: number, y1: number, pad: number, mask: number, out: number[]): number[];
  near(x: number, y: number, r: number, mask: number, out: number[]): number[];
  get(id: number): KnownEntity | undefined;
}

/** Optional exclusions for `blockerLine` / `blockerAt` / `lineBlockers`. */
export interface BlockerFilter {
  /** Entity id to skip (e.g., a seated soldier's own vehicle, or a blast/melee's targeted hull). */
  readonly skip?: number;
  /** Second entity id to skip (e.g., a second seated soldier's vehicle, or melee target). */
  readonly skip2?: number;
  /** Ignore a blocker whose 2D footprint contains the line's start (e.g., a sentry turret looking out of its own box). */
  readonly ignoreStart?: boolean;
  /** Ignore a blocker whose 2D footprint contains the line's end (e.g., fog-of-war probing a hull's center/corners). */
  readonly ignoreEnd?: boolean;
}

const rayIds: number[] = [];
const rayBox: Obb = obb();
const raySpan: Span = { enter: 0, exit: 0 };
const Z_EPS = 1e-9;
const END_EPS = 1e-3;

/** Test one OBB (or one step of a stepped hull) against the 2.5D line within `[0, bestT)`. */
function hitBlockerBox(
  bx: number,
  by: number,
  angle: number,
  hl: number,
  hw: number,
  boxZ0: number,
  top: number,
  x0: number,
  y0: number,
  z0: number,
  dx: number,
  dy: number,
  rise: number,
  bestT: number,
): LineHit | null {
  rayBox.x = bx;
  rayBox.y = by;
  rayBox.angle = angle;
  rayBox.hl = hl;
  rayBox.hw = hw;
  if (!rayObb(rayBox, x0, y0, dx, dy, raySpan)) return null;
  if (raySpan.exit <= raySpan.enter + 1e-12) return null;
  const enter = raySpan.enter;
  if (enter >= bestT) return null;
  const exit = Math.min(raySpan.exit, bestT);
  const zIn = z0 + rise * enter;
  let t = enter;
  let z = zIn;
  let nz = 0;
  if (zIn >= top - Z_EPS) {
    if (rise >= 0 || z0 + rise * exit >= top - Z_EPS) return null;
    t = (top - z0) / rise;
    z = top;
    nz = 1;
  } else if (boxZ0 > 0 && zIn <= boxZ0 + Z_EPS) {
    if (rise <= 0 || z0 + rise * exit <= boxZ0 + Z_EPS) return null;
    t = (boxZ0 - z0) / rise;
    z = boxZ0;
    nz = -1;
  }
  if (t >= bestT) return null;
  const x = x0 + dx * t;
  const y = y0 + dy * t;
  let nx = 0;
  let ny = 0;
  if (nz === 0) {
    const c = smath.cos(angle);
    const s = smath.sin(angle);
    const u = (x - bx) * c + (y - by) * s;
    const v = -(x - bx) * s + (y - by) * c;
    if (Math.abs(Math.abs(u) - hl) <= Math.abs(Math.abs(v) - hw)) {
      const sg = u >= 0 ? 1 : -1;
      nx = c * sg;
      ny = s * sg;
    } else {
      const sg = v >= 0 ? 1 : -1;
      nx = -s * sg;
      ny = c * sg;
    }
  }
  return { t, x, y, tx: Math.floor(x), ty: Math.floor(y), nx, ny, z, nz };
}

/**
 * Shared 2.5D OBB-hull ray test: the first solid vehicle, wreck, or solid object building in `world`
 * that the line passes below the top of, nearer than `maxDist`, or null. Reuses `rayObb` and stepped heights.
 */
export function blockerLine(
  world: BlockerWorld,
  x0: number,
  y0: number,
  z0: number,
  dx: number,
  dy: number,
  rise: number,
  maxDist: number,
  filter?: BlockerFilter,
): LineHit | null {
  if (!world.hasBlockers()) return null;
  const x1 = x0 + dx * maxDist;
  const y1 = y0 + dy * maxDist;
  const skip = filter?.skip ?? -1;
  const skip2 = filter?.skip2 ?? -1;
  const ignoreStart = filter?.ignoreStart === true;
  const ignoreEnd = filter?.ignoreEnd === true;
  let best: LineHit | null = null;
  let bestT = maxDist;
  for (const id of world.along(x0, y0, x1, y1, 0, LAYER.Blocker, rayIds)) {
    if (id === skip || id === skip2) continue;
    const e = world.get(id);
    const shape = e ? solidShape(e) : null;
    if (!e || !shape) continue;
    if (ignoreStart || ignoreEnd) {
      rayBox.x = e.x;
      rayBox.y = e.y;
      rayBox.angle = e.angle;
      rayBox.hl = shape.r;
      rayBox.hw = shape.hw;
      if (ignoreStart && Math.abs(localU(rayBox, x0, y0)) <= shape.r + END_EPS && Math.abs(localV(rayBox, x0, y0)) <= shape.hw + END_EPS) continue;
      if (ignoreEnd && Math.abs(localU(rayBox, x1, y1)) <= shape.r + END_EPS && Math.abs(localV(rayBox, x1, y1)) <= shape.hw + END_EPS) continue;
    }
    if (shape.steps) {
      const c = smath.cos(e.angle);
      const s = smath.sin(e.angle);
      for (const st of shape.steps) {
        const mid = (st.u0 + st.u1) / 2;
        const h = hitBlockerBox(e.x + c * mid, e.y + s * mid, e.angle, (st.u1 - st.u0) / 2, shape.hw, shape.z0, st.z1, x0, y0, z0, dx, dy, rise, bestT);
        if (h) {
          best = h;
          bestT = h.t;
        }
      }
    } else {
      const h = hitBlockerBox(e.x, e.y, e.angle, shape.r, shape.hw, shape.z0, shape.z1, x0, y0, z0, dx, dy, rise, bestT);
      if (h) {
        best = h;
        bestT = h.t;
      }
    }
  }
  return best;
}

/** True when a vertical segment at `(x, y)` spanning `[zLo, zHi]` hits a solid OBB blocker in `world`. */
export function blockerAt(world: BlockerWorld, x: number, y: number, zLo: number, zHi: number, filter?: BlockerFilter): boolean {
  if (!world.hasBlockers() || filter?.ignoreStart || filter?.ignoreEnd) return false;
  const skip = filter?.skip ?? -1;
  const skip2 = filter?.skip2 ?? -1;
  for (const id of world.near(x, y, 0, LAYER.Blocker, rayIds)) {
    if (id === skip || id === skip2) continue;
    const e = world.get(id);
    const shape = e ? solidShape(e) : null;
    if (!e || !shape) continue;
    rayBox.x = e.x;
    rayBox.y = e.y;
    rayBox.angle = e.angle;
    rayBox.hl = shape.r;
    rayBox.hw = shape.hw;
    const u = localU(rayBox, x, y);
    const v = localV(rayBox, x, y);
    if (Math.abs(u) > shape.r || Math.abs(v) > shape.hw) continue;
    const top = topAlong(shape, u);
    if (zLo < top - Z_EPS && (shape.z0 <= 0 || zHi > shape.z0 + Z_EPS)) return true;
  }
  return false;
}

/** Build a `LineBlockers` adapter for `traceLine` / `clearLine` / `lineOfSight` / `blastReaches`; undefined when `world` has no blockers. */
export function lineBlockers(world: BlockerWorld, filter?: BlockerFilter): LineBlockers | undefined {
  if (!world.hasBlockers()) return undefined;
  return {
    ray: (x0, y0, z0, dx, dy, rise, maxDist) => blockerLine(world, x0, y0, z0, dx, dy, rise, maxDist, filter),
    at: (x, y, zLo, zHi) => blockerAt(world, x, y, zLo, zHi, filter),
  };
}

const solidHit: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };

/**
 * Shared 3D segment sweep against solid world OBB hulls only (vehicles, wrecks, solid buildings — skipping
 * soldier bodies and open structures), reusing `segmentEnters` from sim/world/bodies.ts.
 */
export function solidBlockersAlong(
  world: BlockerWorld,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  pad: number,
  out: BodyHit,
): boolean {
  if (!world.hasBlockers()) return false;
  let found = false;
  out.f = Infinity;
  for (const id of world.along(x0, y0, x1, y1, pad, LAYER.Blocker, rayIds)) {
    const e = world.get(id);
    const shape = e ? solidShape(e) : null;
    if (!e || !shape) continue;
    if (!segmentEnters(shape, e.x, e.y, e.angle, x0, y0, z0, x1, y1, z1, pad, solidHit) || solidHit.f >= out.f) continue;
    Object.assign(out, solidHit);
    out.id = id;
    found = true;
  }
  return found;
}

const floodIds: number[] = [];

/** Gather solid non-open OBB blockers near `(x, y)` within `reach` into `out` (for sim/areas/flood.ts). */
export function floodBoxesNear(world: BlockerWorld, x: number, y: number, reach: number, out: FloodBox[]): FloodBox[] {
  out.length = 0;
  if (!world.hasBlockers()) return out;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const half = Math.min(7, Math.ceil(reach));
  for (const id of world.near(cx + 0.5, cy + 0.5, half + 1, LAYER.Blocker, floodIds)) {
    const e = world.get(id);
    const shape = e ? solidShape(e) : null;
    if (!e || !shape) continue;
    out.push({ x: e.x, y: e.y, c: smath.cos(e.angle), s: smath.sin(e.angle), hl: shape.r, hw: shape.hw, shape });
  }
  return out;
}

/** Deterministic pose stamp of solid OBB blockers near `(x, y)` within `reach` (0 when none): invalidates area flood cache on movement/change. */
export function floodBlockerStamp(world: BlockerWorld, x: number, y: number, reach: number): number {
  if (!world.hasBlockers()) return 0;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const half = Math.min(7, Math.ceil(reach));
  let h = 2166136261;
  for (const id of world.near(cx + 0.5, cy + 0.5, half + 1, LAYER.Blocker, floodIds)) {
    const e = world.get(id);
    const shape = e ? solidShape(e) : null;
    if (!e || !shape) continue;
    h = Math.imul(h ^ id, 16777619);
    h = Math.imul(h ^ Math.round(e.x * 16), 16777619);
    h = Math.imul(h ^ Math.round(e.y * 16), 16777619);
    h = Math.imul(h ^ Math.round(e.angle * 32), 16777619);
    h = Math.imul(h ^ Math.round(shape.z1 * 16), 16777619);
  }
  return h | 0;
}

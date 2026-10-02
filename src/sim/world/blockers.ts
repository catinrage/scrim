/**
 * The world's solid boxes (the vehicles: docs/tracks/vehicles.md): entities under `LAYER.Blocker` whose body is a box
 * — a vehicle's hull, a wreck. Soldiers walk round them (sim/soldier-step.ts `bodiesNear` hands them to the move), hulls collide with
 * them (sim/vehicles/collide.ts), a soldier gets out of a hull only where there is room (`roomAt`).
 */
import * as smath from "../../core/smath";
import { tileRange } from "../collision";
import type { SimContext, SimRead } from "../context";
import { SOLDIER_RADIUS } from "../types";
import { LAYER, type Entity } from "./entity";
import { kindOf } from "./kinds";
import { circleOut, obb, type Obb, type Push } from "./obb";
import type { KnownSoldier } from "../known";

const ids: number[] = [];
const scratch = obb();
const p: Push = { nx: 0, ny: 0, depth: 0 };

/** Entity `e`'s solid box now, into `out` (false: it is none — not a box, or not a body now). */
export function solidBox(e: Entity, out: Obb): boolean {
  const shape = kindOf(e).body?.(e);
  if (!shape || shape.shape !== "box" || shape.open) return false;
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

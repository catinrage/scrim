/**
 * Bodies (foundation §3.3 "Bodies"): what a bullet, a blade, a blast or a
 * projectile can strike — every living soldier (a circle of its radius from
 * the floor to its stance's top: sim/stance.ts `bodyTop`) and every entity
 * whose kind has a `body` now (a standing dummy; later vehicles, drones,
 * emplacements, breakable props) — as a `BodyShape`: a circle or a box in
 * plan, filling a band of heights.
 *
 * `segmentEnters` is where a 3D segment enters one — exactly, whatever the
 * segment's length, so a projectile at any speed sweeps its whole tick's path
 * (no tunnelling) — and `bodiesAlong` the first body a segment enters, found
 * through the world's hash (`along`) and tested exactly. A body the segment
 * starts inside of is not struck (its thrower's, as a launch leaves it).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { bodyTop } from "../stance";
import { LAYER, type BodyShape, type BodyStep } from "./entity";
import { kindOf } from "./kind-registry";

/** Where a segment enters a body: the fraction along it (0..1), the point, the body's outward normal there. */
export interface BodyHit {
  id: number;
  f: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

const EPS = 1e-12;

/** The slab test's scratch: the interval inside, and which side gave the entry. */
const slab = { enter: 0, exit: 0, axis: 0, sign: 0 };

/**
 * Clip the interval `slab` to where `p + f·d` lies within [lo, hi]; false once
 * it is empty. `axis` names the side; `sign` is the outward direction of the
 * face it enters through (-1: the `lo` face, moving up the axis; +1: `hi`).
 */
function clip(p: number, d: number, lo: number, hi: number, axis: number): boolean {
  if (Math.abs(d) < EPS) return p >= lo && p <= hi;
  let a = (lo - p) / d;
  let b = (hi - p) / d;
  let sign = -1;
  if (a > b) {
    [a, b] = [b, a];
    sign = 1;
  }
  if (a > slab.enter) {
    slab.enter = a;
    slab.axis = axis;
    slab.sign = sign;
  }
  if (b < slab.exit) slab.exit = b;
  return slab.enter <= slab.exit;
}

/**
 * Where the segment from (x0, y0, z0) to (x1, y1, z1), thickened by `pad` (a
 * projectile's radius), enters body `shape` standing at (bx, by) turned by
 * `angle` (a box's heading): the fraction along the segment and the outward
 * normal there, into `out`. False when it misses it, enters it only past its
 * end, or starts inside it.
 */
export function segmentEnters(shape: BodyShape, bx: number, by: number, angle: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, pad: number, out: BodyHit): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  slab.enter = -Infinity;
  slab.exit = Infinity;
  slab.axis = -1;
  // A box whose top steps along it (a car's low bonnet and bed: sim/world/steps.ts): the first of its stretches it enters.
  if (shape.shape === "box" && shape.steps) {
    if (!enterSteps(shape, shape.steps, bx, by, angle, x0, y0, z0, dx, dy, dz, pad)) return false;
  } else if (shape.shape === "circle") {
    const r = shape.r + pad;
    const fx = x0 - bx;
    const fy = y0 - by;
    const a = dx * dx + dy * dy;
    const c = fx * fx + fy * fy - r * r;
    if (a < EPS) {
      if (c > 0) return false;
    } else {
      const b = fx * dx + fy * dy;
      const disc = b * b - a * c;
      if (disc < 0) return false;
      const s = Math.sqrt(disc);
      slab.enter = (-b - s) / a;
      slab.exit = (-b + s) / a;
      slab.axis = 0;
    }
  } else {
    // Into the box's frame: u along its heading, v across it.
    const c = smath.cos(angle);
    const s = smath.sin(angle);
    const pu = (x0 - bx) * c + (y0 - by) * s;
    const pv = -(x0 - bx) * s + (y0 - by) * c;
    const du = dx * c + dy * s;
    const dv = -dx * s + dy * c;
    if (!clip(pu, du, -shape.r - pad, shape.r + pad, 1) || !clip(pv, dv, -shape.hw - pad, shape.hw + pad, 2)) return false;
  }
  if (!clip(z0, dz, shape.z0 - pad, shape.z1 + pad, 3)) return false;
  const f = slab.enter;
  // Past its end, or starting inside (or wholly behind it).
  if (f > 1 || f < 0 || slab.exit < 0) return false;
  out.f = f;
  out.x = x0 + dx * f;
  out.y = y0 + dy * f;
  out.z = z0 + dz * f;
  out.nx = 0;
  out.ny = 0;
  out.nz = 0;
  // Through the band's top coming down (the sign +: outward is up), or its bottom going up.
  if (slab.axis === 3) out.nz = slab.sign;
  else if (slab.axis === 0) {
    const ex = out.x - bx;
    const ey = out.y - by;
    const d = smath.hypot(ex, ey);
    out.nx = d > EPS ? ex / d : -dx / Math.max(smath.hypot(dx, dy), EPS);
    out.ny = d > EPS ? ey / d : -dy / Math.max(smath.hypot(dx, dy), EPS);
  } else {
    const c = smath.cos(angle);
    const s = smath.sin(angle);
    const sign = slab.sign;
    out.nx = slab.axis === 1 ? c * sign : -s * sign;
    out.ny = slab.axis === 1 ? s * sign : c * sign;
  }
  return true;
}

/**
 * The stretch of stepped box `shape` the segment from (x0, y0, z0) along (dx, dy, dz) enters first — each from the
 * floor to its own top, `pad` thicker — into `slab`: false when it enters none, or starts inside one (inside the body).
 */
function enterSteps(shape: BodyShape, steps: readonly BodyStep[], bx: number, by: number, angle: number, x0: number, y0: number, z0: number, dx: number, dy: number, dz: number, pad: number): boolean {
  const c = smath.cos(angle);
  const s = smath.sin(angle);
  const pu = (x0 - bx) * c + (y0 - by) * s;
  const pv = -(x0 - bx) * s + (y0 - by) * c;
  const du = dx * c + dy * s;
  const dv = -dx * s + dy * c;
  let best = Infinity;
  let exit = 0;
  let axis = -1;
  let sign = 0;
  for (const st of steps) {
    slab.enter = -Infinity;
    slab.exit = Infinity;
    slab.axis = -1;
    if (!clip(pu, du, st.u0 - pad, st.u1 + pad, 1) || !clip(pv, dv, -shape.hw - pad, shape.hw + pad, 2) || !clip(z0, dz, shape.z0 - pad, st.z1 + pad, 3)) continue;
    if (slab.exit < 0) continue;
    if (slab.enter < 0) return false;
    if (slab.enter < best) {
      best = slab.enter;
      exit = slab.exit;
      axis = slab.axis;
      sign = slab.sign;
    }
  }
  if (best === Infinity) return false;
  slab.enter = best;
  slab.exit = exit;
  slab.axis = axis;
  slab.sign = sign;
  return true;
}

/** Scratch for a soldier's body, and for the candidates of one sweep. */
const soldierShape = { shape: "circle" as const, r: 0, hw: 0, z0: 0, z1: 0, profile: "soldier" };
const ids: number[] = [];
const hit: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };

/**
 * The first body the segment from (x0, y0, z0) to (x1, y1, z1), thickened by
 * `pad`, enters — a living soldier, or an entity that is a body now — into
 * `out`; false if none. Ties (probability zero) go to the lower id.
 */
export function bodiesAlong(ctx: SimContext, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, pad: number, out: BodyHit): boolean {
  let found = false;
  out.f = Infinity;
  for (const id of ctx.world.along(x0, y0, x1, y1, pad, LAYER.Body, ids)) {
    const s = ctx.world.soldier(id);
    let entered = false;
    if (s) {
      if (!s.alive) continue;
      soldierShape.r = s.radius;
      // Its band: from where its feet stand (a gunner up in a hull's ring, Phase 8) to its stance's top above them.
      soldierShape.z0 = s.lift;
      soldierShape.z1 = s.lift + bodyTop(s);
      entered = segmentEnters(soldierShape, s.x, s.y, 0, x0, y0, z0, x1, y1, z1, pad, hit);
    } else {
      const e = ctx.world.get(id);
      const shape = e ? kindOf(e).body?.(e) : null;
      if (!e || !shape) continue;
      entered = segmentEnters(shape, e.x, e.y, e.angle, x0, y0, z0, x1, y1, z1, pad, hit);
    }
    if (!entered || hit.f >= out.f) continue;
    Object.assign(out, hit);
    out.id = id;
    found = true;
  }
  return found;
}

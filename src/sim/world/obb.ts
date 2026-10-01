/**
 * Boxes in plan, turned (the vehicles: docs/tracks/vehicles.md): a hull, a wreck — centre, heading, half length along
 * it and half width across it. What the world's solid boxes need: a point's distance to one, a circle pushed out of
 * one (a soldier walking into a hull, a prop a hull drives into), two boxes pushed apart (hulls colliding: the
 * separating axis test), a box pushed out of a tile through its open faces (a hull against a wall), and where a ray
 * enters and leaves one (a round, a line of sight). Pure geometry: numbers in, numbers out, nothing allocated.
 */
import * as smath from "../../core/smath";

/** A turned box in plan: centre (m), heading (rad), half length along the heading and half width across it (m). */
export interface Obb {
  x: number;
  y: number;
  angle: number;
  hl: number;
  hw: number;
}

export const obb = (): Obb => ({ x: 0, y: 0, angle: 0, hl: 0, hw: 0 });

/** How to move something out of an overlap: along (nx, ny) (unit) by `depth` (m). */
export interface Push {
  nx: number;
  ny: number;
  depth: number;
}

export const push = (): Push => ({ nx: 0, ny: 0, depth: 0 });

/** Where a line crosses a box: the distances along it where it enters (0 when it starts inside) and leaves. */
export interface Span {
  enter: number;
  exit: number;
}

const EPS = 1e-9;

/** Point (px, py) in the box's frame: `u` along its heading, `v` across it (to its right). */
export function localU(o: Readonly<Obb>, px: number, py: number): number {
  return (px - o.x) * smath.cos(o.angle) + (py - o.y) * smath.sin(o.angle);
}

export function localV(o: Readonly<Obb>, px: number, py: number): number {
  return -(px - o.x) * smath.sin(o.angle) + (py - o.y) * smath.cos(o.angle);
}

/** The point of the box nearest (px, py) — the point itself inside it — into `out`. */
export function obbNearest(o: Readonly<Obb>, px: number, py: number, out: { x: number; y: number }): { x: number; y: number } {
  const c = smath.cos(o.angle);
  const s = smath.sin(o.angle);
  const dx = px - o.x;
  const dy = py - o.y;
  const u = Math.max(-o.hl, Math.min(o.hl, dx * c + dy * s));
  const v = Math.max(-o.hw, Math.min(o.hw, -dx * s + dy * c));
  out.x = o.x + c * u - s * v;
  out.y = o.y + s * u + c * v;
  return out;
}

/** Distance from (px, py) to the box (0 inside it). */
export function obbDistance(o: Readonly<Obb>, px: number, py: number): number {
  const du = Math.max(0, Math.abs(localU(o, px, py)) - o.hl);
  const dv = Math.max(0, Math.abs(localV(o, px, py)) - o.hw);
  return smath.hypot(du, dv);
}

/**
 * A circle at (cx, cy) of radius r overlapping the box: the way out for the circle (`out`: unit normal away from the
 * box, and how far). False when they do not touch. A centre inside the box leaves through the nearest face.
 */
export function circleOut(o: Readonly<Obb>, cx: number, cy: number, r: number, out: Push): boolean {
  const c = smath.cos(o.angle);
  const s = smath.sin(o.angle);
  const dx = cx - o.x;
  const dy = cy - o.y;
  const u = dx * c + dy * s;
  const v = -dx * s + dy * c;
  const au = Math.abs(u);
  const av = Math.abs(v);
  if (au >= o.hl + r || av >= o.hw + r) return false;
  if (au <= o.hl && av <= o.hw) {
    // Inside: out through the nearest face.
    const fu = o.hl - au;
    const fv = o.hw - av;
    if (fu < fv) {
      const sg = u >= 0 ? 1 : -1;
      out.nx = c * sg;
      out.ny = s * sg;
      out.depth = fu + r;
    } else {
      const sg = v >= 0 ? 1 : -1;
      out.nx = -s * sg;
      out.ny = c * sg;
      out.depth = fv + r;
    }
    return true;
  }
  // Outside the box, near an edge or a corner: away from its nearest point.
  const nu = u - Math.max(-o.hl, Math.min(o.hl, u));
  const nv = v - Math.max(-o.hw, Math.min(o.hw, v));
  const d = smath.hypot(nu, nv);
  if (d >= r) return false;
  const ku = d > EPS ? nu / d : 1;
  const kv = d > EPS ? nv / d : 0;
  out.nx = c * ku - s * kv;
  out.ny = s * ku + c * kv;
  out.depth = r - d;
  return true;
}

/** Half the box's extent along the unit axis (ax, ay). */
function radiusAlong(o: Readonly<Obb>, c: number, s: number, ax: number, ay: number): number {
  return o.hl * Math.abs(c * ax + s * ay) + o.hw * Math.abs(-s * ax + c * ay);
}

/**
 * Two boxes overlapping (the separating axis test over both boxes' axes): the least push that parts them, as the way
 * out for `b` (`out`: the unit normal from a toward b, and the depth). False when they do not overlap.
 */
export function obbOverlap(a: Readonly<Obb>, b: Readonly<Obb>, out: Push): boolean {
  const ca = smath.cos(a.angle);
  const sa = smath.sin(a.angle);
  const cb = smath.cos(b.angle);
  const sb = smath.sin(b.angle);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let best = Infinity;
  let bx = 0;
  let by = 0;
  // The four axes: a's forward and right, b's forward and right.
  for (let i = 0; i < 4; i++) {
    const ax = i === 0 ? ca : i === 1 ? -sa : i === 2 ? cb : -sb;
    const ay = i === 0 ? sa : i === 1 ? ca : i === 2 ? sb : cb;
    const dist = dx * ax + dy * ay;
    const overlap = radiusAlong(a, ca, sa, ax, ay) + radiusAlong(b, cb, sb, ax, ay) - Math.abs(dist);
    if (overlap <= 0) return false;
    if (overlap < best) {
      best = overlap;
      const sg = dist >= 0 ? 1 : -1;
      bx = ax * sg;
      by = ay * sg;
    }
  }
  out.nx = bx;
  out.ny = by;
  out.depth = best;
  return true;
}

/** Open faces of a tile (bits): the side toward −x, +x, −y, +y has no solid neighbour. */
export const FACE = { W: 1, E: 2, N: 4, S: 8 } as const;

/**
 * The box overlapping the unit square of tile (tx, ty): the least push out of it through one of the tile's open faces
 * (`open`: FACE bits — a face shared with a solid neighbour is inside the wall, and pushing through it would snag a
 * hull sliding along a wall on the seams) or along one of the box's own axes (away from the tile). `out`: the way out
 * for the box. False when they do not overlap.
 */
export function tileOut(o: Readonly<Obb>, tx: number, ty: number, open: number, out: Push): boolean {
  const c = smath.cos(o.angle);
  const s = smath.sin(o.angle);
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  const dx = o.x - cx;
  const dy = o.y - cy;
  // The tile's half extent along an axis is 0.5 × (|ax| + |ay|).
  let best = Infinity;
  let bx = 0;
  let by = 0;
  // The tile's axes, each way only through an open face.
  const rx = radiusAlong(o, c, s, 1, 0);
  const ox = rx + 0.5 - Math.abs(dx);
  if (ox <= 0) return false;
  const ry = radiusAlong(o, c, s, 0, 1);
  const oy = ry + 0.5 - Math.abs(dy);
  if (oy <= 0) return false;
  // The box's own axes.
  const tu = 0.5 * (Math.abs(c) + Math.abs(s));
  const du = dx * c + dy * s;
  const ou = o.hl + tu - Math.abs(du);
  if (ou <= 0) return false;
  const dv = -dx * s + dy * c;
  const ov = o.hw + tu - Math.abs(dv);
  if (ov <= 0) return false;
  // Out through the tile's faces, each only if it is open: how far the box must go that way to clear the tile.
  const east = rx + 0.5 - dx;
  const west = rx + 0.5 + dx;
  const south = ry + 0.5 - dy;
  const north = ry + 0.5 + dy;
  if (open & FACE.E && east < best) {
    best = east;
    bx = 1;
    by = 0;
  }
  if (open & FACE.W && west < best) {
    best = west;
    bx = -1;
    by = 0;
  }
  if (open & FACE.S && south < best) {
    best = south;
    bx = 0;
    by = 1;
  }
  if (open & FACE.N && north < best) {
    best = north;
    bx = 0;
    by = -1;
  }
  // Along the box's own axes, away from the tile.
  if (ou < best) {
    best = ou;
    const sg = du >= 0 ? 1 : -1;
    bx = c * sg;
    by = s * sg;
  }
  if (ov < best) {
    best = ov;
    const sg = dv >= 0 ? 1 : -1;
    bx = -s * sg;
    by = c * sg;
  }
  out.nx = bx;
  out.ny = by;
  out.depth = best;
  return true;
}

/**
 * Where the ray from (x0, y0) along the unit (dx, dy) crosses the box (`out`: enter — 0 when it starts inside — and
 * exit, in metres along it). False when it misses it, or it lies wholly behind.
 */
export function rayObb(o: Readonly<Obb>, x0: number, y0: number, dx: number, dy: number, out: Span): boolean {
  const c = smath.cos(o.angle);
  const s = smath.sin(o.angle);
  const pu = (x0 - o.x) * c + (y0 - o.y) * s;
  const pv = -(x0 - o.x) * s + (y0 - o.y) * c;
  const du = dx * c + dy * s;
  const dv = -dx * s + dy * c;
  let enter = -Infinity;
  let exit = Infinity;
  if (Math.abs(du) < EPS) {
    if (Math.abs(pu) > o.hl) return false;
  } else {
    let a = (-o.hl - pu) / du;
    let b = (o.hl - pu) / du;
    if (a > b) [a, b] = [b, a];
    enter = Math.max(enter, a);
    exit = Math.min(exit, b);
  }
  if (Math.abs(dv) < EPS) {
    if (Math.abs(pv) > o.hw) return false;
  } else {
    let a = (-o.hw - pv) / dv;
    let b = (o.hw - pv) / dv;
    if (a > b) [a, b] = [b, a];
    enter = Math.max(enter, a);
    exit = Math.min(exit, b);
  }
  if (enter > exit || exit < 0) return false;
  out.enter = Math.max(0, enter);
  out.exit = exit;
  return true;
}

/** The corners of the box (world), counter-clockwise from its front right: x0, y0, … x3, y3 into `out`. */
export function obbCorners(o: Readonly<Obb>, out: number[]): number[] {
  const c = smath.cos(o.angle);
  const s = smath.sin(o.angle);
  const fx = c * o.hl;
  const fy = s * o.hl;
  const rx = -s * o.hw;
  const ry = c * o.hw;
  out[0] = o.x + fx + rx;
  out[1] = o.y + fy + ry;
  out[2] = o.x + fx - rx;
  out[3] = o.y + fy - ry;
  out[4] = o.x - fx - rx;
  out[5] = o.y - fy - ry;
  out[6] = o.x - fx + rx;
  out[7] = o.y - fy + ry;
  return out;
}

/** The half extents of the box's bounds along x and y (m). */
export function obbReach(o: Readonly<Obb>): { x: number; y: number } {
  const c = Math.abs(smath.cos(o.angle));
  const s = Math.abs(smath.sin(o.angle));
  return { x: o.hl * c + o.hw * s, y: o.hl * s + o.hw * c };
}

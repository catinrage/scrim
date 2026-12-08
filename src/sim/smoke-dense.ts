/**
 * Pure smoke density & carved-hole ray queries (`sim/los.ts`, `sim/smoke-carve.ts`).
 * Split out of `smoke-carve.ts` so `sim/los.ts` never pulls in `sim/projectiles/blast-reach.ts`
 * (which imports `los.ts`), eliminating the `los -> smoke-carve -> blast-reach -> los` cycle.
 */
import * as smath from "../core/smath";
import { floodGaps, floodsPoint, GAP_END, GAP_START } from "./areas/flood";
import type { CarveKind } from "./areas/types";
import { SMOKE_AREA } from "./content/areas";
import { SMOKE_BLOCKS_SIGHT, smokeExtent, type SmokeExtent } from "./smoke";
import type { SmokeCarve, SmokeCloud } from "./state";

export const CARVE = {
  /** A bullet's tunnel. */
  bullet: SMOKE_AREA.carve.bullet as CarveKind,
  /** An HE blast's hole: its radius (`HE.radius` in `sim/projectiles/blast.ts`; a test holds them equal). */
  blast: SMOKE_AREA.carve.blast as CarveKind,
  /** Holes a cloud keeps at once; the most filled-in one gives way. */
  max: SMOKE_AREA.carve.max,
  /** Holes all the clouds keep between them (`render/frame-uniforms.ts` MAX_CARVES). */
  total: 32,
  /** Soft edge (m) of a hole for the density queries: half open at its radius. */
  edge: 0.2,
} as const;

const ext: SmokeExtent = { radius: 0, density: 0 };
const CUT_START: number[] = [];
const CUT_END: number[] = [];
const SPAN = { lo: 0, hi: 0 };
const BAND = { t0: 0, t1: 0 };

/** Open radius (m) of a hole now: its full radius when carved, closing to 0 at its refill time. */
export function carveRadius(c: Readonly<SmokeCloud>, k: Readonly<SmokeCarve>): number {
  const x = (c.age - k.at) / k.refill;
  if (x >= 1) return 0;
  return x <= 0 ? k.radius : k.radius * (1 - x * x);
}

/** How open the cloud is at (x, y) for its holes: 1 in a fresh hole, 0 in untouched smoke (soft edge). */
export function carveOpenAt(c: Readonly<SmokeCloud>, x: number, y: number): number {
  let open = 0;
  for (const k of c.carves) {
    const r = carveRadius(c, k);
    if (r <= 0) continue;
    open = Math.max(open, Math.min(1, Math.max(0, (r - segmentDistance(k, x, y)) / CARVE.edge + 0.5)));
  }
  return open;
}

/** Smoke density at (x, y): the cloud's own (`smokeExtent`) inside its disc and its flood, less what its holes cleared. */
export function smokeDensityAt(c: Readonly<SmokeCloud>, x: number, y: number): number {
  smokeExtent(c, ext);
  if (ext.density <= 0 || smath.hypot(x - c.x, y - c.y) > ext.radius || !floodsPoint(c.flood, x, y)) return 0;
  return ext.density * (1 - carveOpenAt(c, x, y));
}

/** Starts and ends of the dense stretches `denseSpans` found (reused; read them before the next call). */
export const DENSE_START: number[] = [];
export const DENSE_END: number[] = [];

/**
 * Where the ray from (ox, oy) along the unit direction (ux, uy), over [0, len], runs through dense smoke
 * of this cloud: its disc (current radius) where it floods less its open holes, as sorted stretches in
 * `DENSE_START` / `DENSE_END`. Returns how many (0 when the cloud is too thin to block sight).
 */
export function denseSpans(c: Readonly<SmokeCloud>, ox: number, oy: number, ux: number, uy: number, len: number): number {
  smokeExtent(c, ext);
  if (ext.density < SMOKE_BLOCKS_SIGHT || ext.radius <= 0) return 0;
  const fx = ox - c.x;
  const fy = oy - c.y;
  const b = fx * ux + fy * uy;
  const disc = b * b - (fx * fx + fy * fy - ext.radius * ext.radius);
  if (disc <= 0) return 0;
  const sq = Math.sqrt(disc);
  const c0 = Math.max(0, -b - sq);
  const c1 = Math.min(len, -b + sq);
  if (c1 <= c0) return 0;
  let cuts = 0;
  if (c.flood) {
    const gaps = floodGaps(c.flood, ox, oy, ux, uy, c0, c1);
    for (let i = 0; i < gaps; i++) {
      CUT_START[cuts] = GAP_START[i]!;
      CUT_END[cuts++] = GAP_END[i]!;
    }
  }
  for (const k of c.carves) {
    const r = carveRadius(c, k);
    if (r <= 0 || !capsuleSpan(k, r, ox, oy, ux, uy)) continue;
    const s = Math.max(SPAN.lo, c0);
    const e = Math.min(SPAN.hi, c1);
    if (e <= s) continue;
    let i = cuts++;
    while (i > 0 && CUT_START[i - 1]! > s) {
      CUT_START[i] = CUT_START[i - 1]!;
      CUT_END[i] = CUT_END[i - 1]!;
      i--;
    }
    CUT_START[i] = s;
    CUT_END[i] = e;
  }
  let n = 0;
  let at = c0;
  for (let i = 0; i < cuts; i++) {
    if (CUT_START[i]! > at) {
      DENSE_START[n] = at;
      DENSE_END[n++] = CUT_START[i]!;
    }
    at = Math.max(at, CUT_END[i]!);
  }
  if (at < c1) {
    DENSE_START[n] = at;
    DENSE_END[n++] = c1;
  }
  return n;
}

function segmentDistance(k: Readonly<SmokeCarve>, x: number, y: number): number {
  const wx = k.bx - k.ax;
  const wy = k.by - k.ay;
  const l2 = wx * wx + wy * wy;
  const t = l2 > 1e-18 ? Math.min(1, Math.max(0, ((x - k.ax) * wx + (y - k.ay) * wy) / l2)) : 0;
  return smath.hypot(x - (k.ax + wx * t), y - (k.ay + wy * t));
}

function capsuleSpan(k: Readonly<SmokeCarve>, r: number, ox: number, oy: number, ux: number, uy: number): boolean {
  SPAN.lo = Infinity;
  SPAN.hi = -Infinity;
  discSpan(k.ax, k.ay, r, ox, oy, ux, uy);
  discSpan(k.bx, k.by, r, ox, oy, ux, uy);
  const wx = k.bx - k.ax;
  const wy = k.by - k.ay;
  const l = smath.hypot(wx, wy);
  if (l > 1e-9) {
    const ex = wx / l;
    const ey = wy / l;
    const px = ox - k.ax;
    const py = oy - k.ay;
    BAND.t0 = -Infinity;
    BAND.t1 = Infinity;
    band(px * ex + py * ey, ux * ex + uy * ey, 0, l);
    band(-px * ey + py * ex, -ux * ey + uy * ex, -r, r);
    if (BAND.t0 < BAND.t1) {
      SPAN.lo = Math.min(SPAN.lo, BAND.t0);
      SPAN.hi = Math.max(SPAN.hi, BAND.t1);
    }
  }
  return SPAN.lo < SPAN.hi;
}

function discSpan(cx: number, cy: number, r: number, ox: number, oy: number, ux: number, uy: number): void {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * ux + fy * uy;
  const disc = b * b - (fx * fx + fy * fy - r * r);
  if (disc <= 0) return;
  const sq = Math.sqrt(disc);
  SPAN.lo = Math.min(SPAN.lo, -b - sq);
  SPAN.hi = Math.max(SPAN.hi, -b + sq);
}

function band(v0: number, dv: number, lo: number, hi: number): void {
  if (Math.abs(dv) < 1e-12) {
    if (v0 < lo || v0 > hi) BAND.t0 = Infinity;
    return;
  }
  const a = (lo - v0) / dv;
  const b = (hi - v0) / dv;
  BAND.t0 = Math.max(BAND.t0, Math.min(a, b));
  BAND.t1 = Math.min(BAND.t1, Math.max(a, b));
}

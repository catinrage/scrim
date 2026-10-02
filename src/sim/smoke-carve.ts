/**
 * CS2-style smoke carving (user feedback): every bullet whose ray crosses a
 * smoke cloud clears a tunnel along it for a moment — a capsule of
 * CARVE.bullet.radius round the part of the ray inside the cloud — and an HE
 * blast clears a disc of its radius. A hole is open when carved and closes to
 * nothing over its `refill` seconds (`carveRadius`: slowly at first, then
 * swirling shut). Carves live in the cloud (`SmokeCloud.carves`: plain data,
 * hashed, at most CARVE.max a cloud and CARVE.total over all of them, the
 * most filled-in one giving way), so the sim's
 * line of sight (sim/los.ts: bots, flashbangs, the fog of war) sees down a
 * fresh tunnel. Hitscan damage ignores smoke, as before.
 *
 * Queries for the client (pure): `carveRadius` (a hole's open radius now),
 * `carveOpenAt` / `smokeDensityAt` (how open, how thick at a point, with a
 * soft edge CARVE.edge wide that is half open at the hole's radius), and
 * `denseSpans` (the stretches of a ray in dense, uncarved smoke) under
 * los.ts's `denseLength` and `smokeSeeReach` (the eye row's rule).
 *
 * Since the area framework (foundation P5) what is carved is the world's
 * sight blockers (`World.sightBlockers`: the clouds that hide, in id order),
 * each by its own definition's carve kinds (`AreaDef.carve`; smoke's are
 * CARVE): a hole means something only where the area hides what is behind it.
 */
import * as smath from "../core/smath";
import { floodGaps, floodsPoint, GAP_END, GAP_START } from "./areas/flood";
import { blastReaches } from "./projectiles/blast-reach";
import type { CarveKind } from "./areas/types";
import { AREAS } from "./content";
import { SMOKE_AREA } from "./content/areas";
import { isPrediction, type SimContext } from "./context";
import { SMOKE_BLOCKS_SIGHT, smokeExtent, type SmokeExtent } from "./smoke";
import type { SmokeCarve, SmokeCloud } from "./state";

export type { CarveKind } from "./areas/types";

export const CARVE = {
  /** A bullet's tunnel. */
  bullet: SMOKE_AREA.carve.bullet as CarveKind,
  /** An HE blast's hole: its radius (HE.radius in sim/projectiles/blast.ts; a test holds them equal). */
  blast: SMOKE_AREA.carve.blast as CarveKind,
  /** Holes a cloud keeps at once; the most filled-in one gives way. */
  max: SMOKE_AREA.carve.max,
  /**
   * Holes all the clouds keep between them: what a frame carries (render/frame-uniforms.ts MAX_CARVES; a test holds
   * them equal). At it the most filled-in hole anywhere gives way, so the fog the GPU draws, the fog of war the client
   * asks and the bots' sight all walk the very same holes (C12).
   */
  total: 32,
  /** Soft edge (m) of a hole for the density queries: half open at its radius. */
  edge: 0.2,
} as const;

const ext: SmokeExtent = { radius: 0, density: 0 };
/** Where a blast must reach to carve a cloud it went off outside of: its heart, at chest height (m). */
const CLOUD_HEART = 1.2;

/** Open radius (m) of a hole now: its full radius when carved, closing to 0 at its refill time. */
export function carveRadius(c: Readonly<SmokeCloud>, k: Readonly<SmokeCarve>): number {
  const x = (c.age - k.at) / k.refill;
  if (x >= 1) return 0;
  return x <= 0 ? k.radius : k.radius * (1 - x * x);
}

/** A bullet flew from (x0, y0) to (x1, y1): carve a tunnel through every cloud it crossed. */
export function carveBullet(ctx: SimContext, x0: number, y0: number, x1: number, y1: number): void {
  const clouds = ctx.world.sightBlockers();
  // A prediction's round carves nothing (sim/predict.ts): the cloud is the world's.
  if (clouds.length === 0 || isPrediction(ctx)) return;
  const len = smath.hypot(x1 - x0, y1 - y0);
  if (len < 1e-9) return;
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  for (const c of clouds) {
    const carve = AREAS.get(c.def).carve;
    if (!carve?.bullet || !present(c)) continue;
    // The part of the ray inside the cloud's full disc (it may still be swelling).
    const fx = x0 - c.x;
    const fy = y0 - c.y;
    const b = fx * ux + fy * uy;
    const disc = b * b - (fx * fx + fy * fy - c.radius * c.radius);
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const t0 = Math.max(0, -b - sq);
    const t1 = Math.min(len, -b + sq);
    if (t1 <= t0) continue;
    addCarve(ctx, c, "bullet", x0 + ux * t0, y0 + uy * t0, x0 + ux * t1, y0 + uy * t1, carve.bullet, carve.max);
  }
}

/**
 * A blast at (x, y), `z` up, clears a disc of `radius` through every cloud it
 * reaches (its definition's refill): one it went off in, or whose heart it
 * reaches (sim/projectiles/blast-reach.ts) — never one past a wall.
 */
export function carveBlast(ctx: SimContext, x: number, y: number, radius: number, z = 0.2): void {
  if (isPrediction(ctx)) return;
  for (const c of ctx.world.sightBlockers()) {
    const carve = AREAS.get(c.def).carve;
    const blast = carve?.blast;
    if (!blast || !present(c) || smath.hypot(x - c.x, y - c.y) >= c.radius + radius) continue;
    if (!floodsPoint(c.flood, x, y) && !blastReaches(ctx.map, x, y, z, c.x, c.y, CLOUD_HEART)) continue;
    addCarve(ctx, c, "blast", x, y, x, y, radius === blast.radius ? blast : { radius, refill: blast.refill }, carve.max);
  }
}

/** Forget the holes that have filled back in (once per tick, as the cloud ages). */
export function pruneCarves(c: SmokeCloud): void {
  for (let i = c.carves.length - 1; i >= 0; i--) if (c.age - c.carves[i]!.at >= c.carves[i]!.refill) c.carves.splice(i, 1);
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

/** Smoke density at (x, y): the cloud's own (smokeExtent) inside its disc and its flood, less what its holes cleared. */
export function smokeDensityAt(c: Readonly<SmokeCloud>, x: number, y: number): number {
  smokeExtent(c, ext);
  if (ext.density <= 0 || smath.hypot(x - c.x, y - c.y) > ext.radius || !floodsPoint(c.flood, x, y)) return 0;
  return ext.density * (1 - carveOpenAt(c, x, y));
}

/** Starts and ends of the dense stretches `denseSpans` found (reused; read them before the next call). */
export const DENSE_START: number[] = [];
export const DENSE_END: number[] = [];

/**
 * Where the ray from (ox, oy) along the unit direction (ux, uy), over
 * [0, len], runs through dense smoke of this cloud: its disc (current radius)
 * where it floods (sim/areas/flood.ts: never beyond a wall) less its open
 * holes, as sorted stretches in DENSE_START / DENSE_END. Returns how many (0
 * when the cloud is too thin to block sight).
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
  // Where the ray leaves the cloud's flood: past a wall, beyond its reach round a doorway (in order already).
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
    // Insertion by start: a handful of holes at most.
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

// ------------------------------------------------------------------ internals

const CUT_START: number[] = [];
const CUT_END: number[] = [];
const SPAN = { lo: 0, hi: 0 };
const BAND = { t0: 0, t1: 0 };

/** A cloud there to carve: started, not yet gone. */
function present(c: Readonly<SmokeCloud>): boolean {
  smokeExtent(c, ext);
  return ext.radius > 0 && ext.density > 0;
}

function addCarve(ctx: SimContext, c: SmokeCloud, source: "bullet" | "blast", ax: number, ay: number, bx: number, by: number, kind: CarveKind, max: number): void {
  pushCarve(ctx, c, ax, ay, bx, by, kind, max);
  ctx.emit("smokeCarve", { smokeId: c.id, source, ax, ay, bx, by, radius: kind.radius, refill: kind.refill });
}

/** A hole into cloud `c`'s list, the most filled-in one giving way at its `max` (or, at CARVE.total over all the clouds, anywhere). */
function pushCarve(ctx: SimContext, c: SmokeCloud, ax: number, ay: number, bx: number, by: number, kind: CarveKind, max: number): void {
  if (c.carves.length >= max) c.carves.splice(mostFilled(c), 1);
  else makeRoom(ctx);
  c.carves.push({ ax, ay, bx, by, radius: kind.radius, at: c.age, refill: kind.refill });
}

/**
 * A searing light at (x, y) burns a disc of `radius` m through cloud `c` (light and shadow: sim/areas/swallow.ts) — one
 * that light carves (its definition's `carve.light`: that refill), where the light stands in it. No `smokeCarve`: a
 * bullet's and a blast's holes are announced for their looks; what sears says so itself (`sear`). True when it carved.
 */
export function carveLight(ctx: SimContext, c: SmokeCloud & { readonly def: string }, x: number, y: number, radius: number): boolean {
  if (isPrediction(ctx)) return false;
  const carve = AREAS.get(c.def).carve;
  const light = carve?.light;
  if (!light || !present(c) || !floodsPoint(c.flood, x, y) || smath.hypot(x - c.x, y - c.y) >= ext.radius + radius) return false;
  pushCarve(ctx, c, x, y, x, y, { radius, refill: light.refill }, carve.max);
  return true;
}

/** With CARVE.total holes over all the clouds already, the one closest to filled in anywhere gives way (the first of equals, the clouds in id order). */
function makeRoom(ctx: SimContext): void {
  const clouds = ctx.world.sightBlockers();
  let total = 0;
  for (const c of clouds) total += c.carves.length;
  if (total < CARVE.total) return;
  let from: SmokeCloud | null = null;
  let index = 0;
  let most = -Infinity;
  for (const c of clouds) {
    for (let i = 0; i < c.carves.length; i++) {
      const k = c.carves[i]!;
      const filled = (c.age - k.at) / k.refill;
      if (filled <= most) continue;
      most = filled;
      from = c;
      index = i;
    }
  }
  from?.carves.splice(index, 1);
}

/** Index of the hole closest to filled in (the first of equals). */
function mostFilled(c: Readonly<SmokeCloud>): number {
  let best = 0;
  let most = -Infinity;
  c.carves.forEach((k, i) => {
    const filled = (c.age - k.at) / k.refill;
    if (filled > most) {
      most = filled;
      best = i;
    }
  });
  return best;
}

/** Distance from (x, y) to a hole's axis. */
function segmentDistance(k: Readonly<SmokeCarve>, x: number, y: number): number {
  const wx = k.bx - k.ax;
  const wy = k.by - k.ay;
  const l2 = wx * wx + wy * wy;
  const t = l2 > 1e-18 ? Math.min(1, Math.max(0, ((x - k.ax) * wx + (y - k.ay) * wy) / l2)) : 0;
  return smath.hypot(x - (k.ax + wx * t), y - (k.ay + wy * t));
}

/**
 * Where the line (ox, oy) + t (ux, uy) is inside the capsule of radius r round
 * a hole's axis: [SPAN.lo, SPAN.hi]. The capsule is convex, so that is the
 * hull of the line's spans in its two end discs and its middle band.
 */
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
    // Along the axis within [0, l], across it within [-r, r].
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

/** Narrow [BAND.t0, BAND.t1] to where lo <= v0 + t dv <= hi. */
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

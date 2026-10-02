/**
 * Smoke carving as the eye's row sees it (feedback round, CS2-style): the
 * CPU reference of the GLSL in render/glsl/smoke-carve.ts, which the eye's
 * occlusion row walks per angle. A cloud's holes (bullet tunnels, blast
 * discs: sim/smoke-carve.ts) are left out of its dense stretch along a ray,
 * and the reach ends where the dense smoke crossed adds up to
 * SMOKE_SEE_INTO — exactly the sim's `smokeSeeReach` (sim/los.ts), so the
 * fog of war, `Visibility.canSee` and the bots agree on what a tunnel shows
 * (tests/feedback-sight.test.ts).
 *
 * Also builds sight's view of a sim cloud (`smokeDisc`: its extent, open
 * holes and flood — sim/areas/flood.ts: its disc past a wall is not dense
 * either —, and whether it swallows light) and bounds a frame's holes to MAX_CARVES (`limitCarves`: the least
 * filled in are kept), so the GPU row and this reference see the same holes.
 */
import type { CarveView, FloodView } from "../render/frame";
import { floodGaps, GAP_END, GAP_START, type Flood } from "../sim/areas/flood";
import { MAX_CARVES } from "../render/frame-uniforms";
import { CARVE_AXIS_MIN, SMOKE_SEE_INTO } from "../render/occlusion-layout";
import { AREAS } from "../sim/content";
import { smokeExtent, type SmokeExtent } from "../sim/smoke";
import { carveRadius } from "../sim/smoke-carve";
import type { SmokeCloud } from "../sim/state";
import type { SmokeDisc } from "./sight";

/** A hole as sight needs it: the capsule round a–b with its open radius now. */
export type CarveCapsule = Readonly<Pick<CarveView, "ax" | "ay" | "bx" | "by" | "radius">>;

/** Where the last `capsuleSpan` found the line inside the capsule (read before the next call). */
export const CAPSULE_SPAN = { lo: 0, hi: 0 };

/**
 * Where the line o + t·d (d a unit vector) runs inside the capsule of a
 * hole: [CAPSULE_SPAN.lo, CAPSULE_SPAN.hi]; false when it misses. The
 * capsule is convex, so that is the hull of the line's spans through its two
 * end discs and its middle band (the sim's own rule, sim/smoke-carve.ts).
 */
export function capsuleSpan(k: CarveCapsule, ox: number, oy: number, dx: number, dy: number): boolean {
  const r = k.radius;
  let lo = Infinity;
  let hi = -Infinity;
  for (let end = 0; end < 2; end++) {
    const fx = ox - (end === 0 ? k.ax : k.bx);
    const fy = oy - (end === 0 ? k.ay : k.by);
    const b = fx * dx + fy * dy;
    const disc = b * b - (fx * fx + fy * fy - r * r);
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    lo = Math.min(lo, -b - sq);
    hi = Math.max(hi, -b + sq);
  }
  const wx = k.bx - k.ax;
  const wy = k.by - k.ay;
  const l = Math.hypot(wx, wy);
  if (l > CARVE_AXIS_MIN) {
    const ex = wx / l;
    const ey = wy / l;
    const px = ox - k.ax;
    const py = oy - k.ay;
    // Along the axis within [0, l], across it within [-r, r].
    let t0 = -Infinity;
    let t1 = Infinity;
    const slab = (v0: number, dv: number, a: number, c: number): void => {
      if (Math.abs(dv) < 1e-12) {
        if (v0 < a || v0 > c) t0 = Infinity;
        return;
      }
      const s0 = (a - v0) / dv;
      const s1 = (c - v0) / dv;
      t0 = Math.max(t0, Math.min(s0, s1));
      t1 = Math.min(t1, Math.max(s0, s1));
    };
    slab(px * ex + py * ey, dx * ex + dy * ey, 0, l);
    slab(-px * ey + py * ex, -dx * ey + dy * ex, -r, r);
    if (t0 < t1) {
      lo = Math.min(lo, t0);
      hi = Math.max(hi, t1);
    }
  }
  CAPSULE_SPAN.lo = lo;
  CAPSULE_SPAN.hi = hi;
  return lo < hi;
}

const CUT_START: number[] = [];
const CUT_END: number[] = [];

/**
 * How far along the ray from (ox, oy) in the unit direction (dx, dy) the eye
 * sees through a cloud whose disc it crosses over [enter, end], its holes
 * and the stretches outside its flood (past a wall) left out: where the
 * dense smoke crossed adds up to SMOKE_SEE_INTO, or Infinity when it never
 * does (the sim's smokeSeeReach).
 */
export function carvedReach(carves: readonly CarveCapsule[], ox: number, oy: number, dx: number, dy: number, enter: number, end: number, flood?: FloodView): number {
  let cuts = 0;
  if (flood && flood.w > 0) {
    const n = floodGaps(flood as Flood, ox, oy, dx, dy, enter, end);
    for (let i = 0; i < n; i++) {
      CUT_START[cuts] = GAP_START[i]!;
      CUT_END[cuts++] = GAP_END[i]!;
    }
  }
  for (const k of carves) {
    if (k.radius <= 0 || !capsuleSpan(k, ox, oy, dx, dy)) continue;
    const s = Math.max(CAPSULE_SPAN.lo, enter);
    const e = Math.min(CAPSULE_SPAN.hi, end);
    if (e <= s) continue;
    // Insertion by start (a handful of holes).
    let i = cuts++;
    while (i > 0 && CUT_START[i - 1]! > s) {
      CUT_START[i] = CUT_START[i - 1]!;
      CUT_END[i] = CUT_END[i - 1]!;
      i--;
    }
    CUT_START[i] = s;
    CUT_END[i] = e;
  }
  let at = enter;
  let seen = 0;
  for (let i = 0; i < cuts; i++) {
    const s = CUT_START[i]!;
    if (s > at) {
      if (seen + (s - at) > SMOKE_SEE_INTO) return at + (SMOKE_SEE_INTO - seen);
      seen += s - at;
    }
    at = Math.max(at, CUT_END[i]!);
  }
  if (end > at && seen + (end - at) > SMOKE_SEE_INTO) return at + (SMOKE_SEE_INTO - seen);
  return Infinity;
}

const extent: SmokeExtent = { radius: 0, density: 0 };

/** Sight's view of a sim cloud (null when it is not there yet or gone): its extent now, its open holes and its flood. */
export function smokeDisc(c: Readonly<SmokeCloud>): (SmokeDisc & { carves: CarveView[]; flood?: FloodView; swallows?: boolean }) | null {
  smokeExtent(c, extent);
  if (extent.radius <= 0 || extent.density <= 0) return null;
  const carves: CarveView[] = [];
  for (const k of c.carves) {
    const radius = carveRadius(c, k);
    if (radius > 0) carves.push({ ax: k.ax, ay: k.ay, bx: k.bx, by: k.by, radius, fill: Math.min(1, Math.max(0, (c.age - k.at) / k.refill)) });
  }
  const def = (c as { readonly def?: string }).def;
  const swallows = def !== undefined && AREAS.find(def)?.swallows !== undefined;
  return { x: c.x, y: c.y, radius: extent.radius, density: extent.density, carves, ...(c.flood ? { flood: c.flood } : {}), ...(swallows ? { swallows } : {}) };
}

/**
 * Keep at most `max` holes over all these clouds (the uniform block's
 * MAX_CARVES): the least filled in stay, each cloud's in their order.
 * Changes the clouds' `carves` lists in place.
 */
export function limitCarves(discs: readonly { carves?: CarveView[] }[], max = MAX_CARVES): void {
  let total = 0;
  for (const d of discs) total += d.carves?.length ?? 0;
  if (total <= max) return;
  const fills: number[] = [];
  for (const d of discs) for (const k of d.carves ?? []) fills.push(k.fill);
  fills.sort((a, b) => a - b);
  // Keep every hole less filled than the cut; of those exactly at it, the first ones met.
  const cut = fills[max - 1]!;
  let atCut = fills.slice(0, max).filter((f) => f === cut).length;
  for (const d of discs) {
    if (!d.carves) continue;
    d.carves = d.carves.filter((k) => k.fill < cut || (k.fill === cut && atCut-- > 0));
  }
}

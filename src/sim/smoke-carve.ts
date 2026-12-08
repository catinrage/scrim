/**
 * CS2-style smoke carving (user feedback): every bullet whose ray crosses a smoke cloud clears a
 * tunnel along it, and an HE blast clears a disc of its radius. Pure ray/density queries live in
 * `sim/smoke-dense.ts` (re-exported here) so `sim/los.ts` never creates a cycle through `blast-reach.ts`.
 */
import * as smath from "../core/smath";
import { floodsPoint } from "./areas/flood";
import type { CarveKind } from "./areas/types";
import { AREAS } from "./content";
import { isPrediction, type SimContext } from "./context";
import { blastReaches } from "./projectiles/blast-reach";
import { smokeExtent, type SmokeExtent } from "./smoke";
import { CARVE } from "./smoke-dense";
import type { SmokeCloud } from "./state";

export type { CarveKind } from "./areas/types";
export { CARVE, carveOpenAt, carveRadius, DENSE_END, DENSE_START, denseSpans, smokeDensityAt } from "./smoke-dense";

const ext: SmokeExtent = { radius: 0, density: 0 };
/** Where a blast must reach to carve a cloud it went off outside of: its heart, at chest height (m). */
const CLOUD_HEART = 1.2;

/** A bullet flew from (x0, y0) to (x1, y1): carve a tunnel through every cloud it crossed. */
export function carveBullet(ctx: SimContext, x0: number, y0: number, x1: number, y1: number): void {
  const clouds = ctx.world.sightBlockers();
  if (clouds.length === 0 || isPrediction(ctx)) return;
  const len = smath.hypot(x1 - x0, y1 - y0);
  if (len < 1e-9) return;
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  for (const c of clouds) {
    const carve = AREAS.get(c.def).carve;
    if (!carve?.bullet || !present(c)) continue;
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
 * reaches (`sim/projectiles/blast-reach.ts`) — never one past a wall.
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

/** A cloud there to carve: started, not yet gone. */
function present(c: Readonly<SmokeCloud>): boolean {
  smokeExtent(c, ext);
  return ext.radius > 0 && ext.density > 0;
}

function addCarve(ctx: SimContext, c: SmokeCloud, source: "bullet" | "blast", ax: number, ay: number, bx: number, by: number, kind: CarveKind, max: number): void {
  pushCarve(ctx, c, ax, ay, bx, by, kind, max);
  ctx.emit("smokeCarve", { smokeId: c.id, source, ax, ay, bx, by, radius: kind.radius, refill: kind.refill });
}

/** A hole into cloud `c`'s list, the most filled-in one giving way at its `max` (or, at `CARVE.total` over all the clouds, anywhere). */
function pushCarve(ctx: SimContext, c: SmokeCloud, ax: number, ay: number, bx: number, by: number, kind: CarveKind, max: number): void {
  if (c.carves.length >= max) c.carves.splice(mostFilled(c), 1);
  else makeRoom(ctx);
  c.carves.push({ ax, ay, bx, by, radius: kind.radius, at: c.age, refill: kind.refill });
}

/**
 * A searing light at (x, y) burns a disc of `radius` m through cloud `c` (`sim/areas/swallow.ts`) — one
 * that light carves (its definition's `carve.light`: that refill), where the light stands in it.
 */
export function carveLight(ctx: SimContext, c: SmokeCloud & { readonly def: string }, x: number, y: number, radius: number): boolean {
  if (isPrediction(ctx)) return false;
  const carve = AREAS.get(c.def).carve;
  const light = carve?.light;
  if (!light || !present(c) || !floodsPoint(c.flood, x, y) || smath.hypot(x - c.x, y - c.y) >= ext.radius + radius) return false;
  pushCarve(ctx, c, x, y, x, y, { radius, refill: light.refill }, carve.max);
  return true;
}

/** With `CARVE.total` holes over all the clouds already, the one closest to filled in anywhere gives way. */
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

/**
 * A push that areas obey (surfaces and the elements: a gust of wind — sim/items/gust.ts), on top of the one wind they
 * drift on (sim/areas/drift.ts).
 *
 * A push is a cone (from a point along a direction: sim/items/backblast.ts `coneShare`, the area's disc as its body)
 * and a speed. Each area it reaches — an open line from the cone's point to the nearest point of the area's disc, as
 * a blast reaches — takes it as its definition says:
 *
 * - **A cloud** (an area that drifts: smoke, gas, a freezing vapour) is blown along: it takes `drift.push` of the
 *   push's speed (all of it when absent; × how much of the cone reaches it) as a velocity of its own — the entity's
 *   `vx, vy` —, which carries its centre along the cone's direction and dies away (`carryArea`: PUSH.keep a tick, so a
 *   cloud pushed at 5 m/s travels 2.6 m). Carried as the wind carries it: only over ground as high as its origin's,
 *   sliding along a wall it meets, stopping against one it runs into.
 * - **A burning pool** (an area that spreads: a Molotov's fire) is fanned, by `spread.fan` (1 when absent): its fire
 *   leans downwind — it takes PUSH.lean of the push's speed as a velocity, as a cloud does —, flares up (its strength
 *   back toward whole, its radius out toward its spread's reach: PUSH.grow m at a full push) and burns on (PUSH.feed
 *   s of its life given back, never younger than new).
 * - Anything else (ice, water, a flare, a zone) holds its ground.
 *
 * Deterministic: areas in id order, no randomness. In a prediction (sim/predict.ts) a push is counted and nothing
 * is written: the areas are the server's to move.
 */
import * as smath from "../../core/smath";
import { isPrediction, type SimContext, type SimRead } from "../context";
import { coneShare } from "../items/backblast";
import { blastReaches } from "../projectiles/blast-reach";
import type { SmokeExtent } from "../smoke";
import { AREA, areaDef, areaExtent } from "./area";
import { moveArea } from "./drift";
import type { AreaEntity } from "./types";
import { TICK_DT } from "../types";
import type { Known } from "../known";

export const PUSH = {
  /** The share of its push velocity an area keeps each tick. */
  keep: 0.97,
  /** Slower than this (m/s) a pushed area has stopped. */
  still: 0.05,
  /** A fanned pool: the share of the push's speed it leans at, how far its radius grows (m), the life it is given back (s) and the strength, at a full push. */
  lean: 0.35,
  grow: 0.5,
  feed: 0.6,
  flare: 0.3,
  /** The height the push reaches an area at (m). */
  z: 0.5,
} as const;

/** A push: from (x, y), `z` up, along `angle`, `arc` rad either side and `length` m long, at `speed` m/s. */
export interface AreaPush {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly arc: number;
  readonly length: number;
  readonly speed: number;
}

const extent: SmokeExtent = { radius: 0, density: 0 };

/** How much of push `p` reaches area `a` (0..1; 0: out of its cone, or a wall between). */
export function pushShare(ctx: Pick<SimRead, "map">, a: Readonly<Known<AreaEntity>>, p: AreaPush): number {
  areaExtent(a, extent);
  if (extent.radius <= 0 || extent.density <= 0) return 0;
  const share = coneShare(p.x, p.y, smath.cos(p.angle), smath.sin(p.angle), p.arc, p.length, a.x, a.y, extent.radius);
  if (share <= 0) return 0;
  // The nearest point of its disc to where the push comes from (that point itself, from inside it).
  const d = smath.hypot(a.x - p.x, a.y - p.y);
  const k = d > extent.radius ? (d - extent.radius) / d : 0;
  return blastReaches(ctx.map, p.x, p.y, p.z, p.x + (a.x - p.x) * k, p.y + (a.y - p.y) * k, PUSH.z) ? share : 0;
}

/** Push `p` on every area: clouds blown along, burning pools fanned. How many it moved. */
export function pushAreas(ctx: SimContext, p: AreaPush): number {
  const ux = smath.cos(p.angle);
  const uy = smath.sin(p.angle);
  let moved = 0;
  for (const a of ctx.world.all(AREA)) {
    const def = areaDef(a);
    const blown = def.drift ? (def.drift.push ?? 1) : 0;
    const fanned = def.spread ? (def.spread.fan ?? 1) : 0;
    if (blown <= 0 && fanned <= 0) continue;
    const share = pushShare(ctx, a, p);
    if (share <= 0) continue;
    moved++;
    if (isPrediction(ctx)) continue;
    const v = p.speed * share * (blown > 0 ? blown : fanned * PUSH.lean);
    a.vx += ux * v;
    a.vy += uy * v;
    if (fanned <= 0) continue;
    const k = share * fanned;
    a.strength = Math.min(1, a.strength + PUSH.flare * k);
    a.radius = Math.max(a.radius, Math.min(def.radius * def.spread!.reach, a.radius + PUSH.grow * k));
    a.age = Math.max(0, a.age - PUSH.feed * k);
  }
  return moved;
}

/** One tick of the velocity a push left area `a` with: its centre carried along, the push dying away. */
export function carryArea(ctx: SimContext, a: AreaEntity): void {
  const moved = moveArea(ctx, a, a.vx * TICK_DT, a.vy * TICK_DT);
  // Against a wall it stops on that axis (it does not gather speed to slip past later).
  a.vx = (moved & 1) !== 0 ? a.vx * PUSH.keep : 0;
  a.vy = (moved & 2) !== 0 ? a.vy * PUSH.keep : 0;
  if (smath.hypot(a.vx, a.vy) < PUSH.still) a.vx = a.vy = 0;
}

/**
 * What Beacon's bots read of a map (sim/beacon/bot-brain.ts): for each beacon spot, worked out once from its place,
 * its ring and the tiles a bot walks (sim/bot-nav.ts) — derived, never state, never a map by its id:
 *
 * - **inside**: places to stand in the ring, the most cover about them first, apart from each other; each watches
 *   out from the light (whoever comes, comes from outside);
 * - **edge**: places just out of the light's pool, in the dark round it, with a clear line to the ring at chest
 *   height — where the ring is held from: whoever steps into the light there is lit, and shot. Each watches the light.
 *   Which a team takes first leans to its own side of the ring (`edgeFor`).
 */
import * as smath from "../../core/smath";
import { botGrid, roomFor } from "../bot-nav";
import { BEACONS } from "../content";
import { BEACON_DEFS } from "../content/beacon";
import type { GameMap } from "../game-map";
import { clearLine } from "../los";
import { forTiles } from "../strike/bot-field";
import { EYE_HEIGHT } from "../types";
import { BEACON_BOTS } from "./bot-types";
import { beaconSpots } from "./map";

/** A place to stand, and which way to watch from it (rad). */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly face: number;
}

export interface RingPlan {
  readonly x: number;
  readonly y: number;
  /** The ring's radius (m). */
  readonly ring: number;
  readonly inside: readonly Spot[];
  readonly edge: readonly Spot[];
}

/** How spots are kept: so many, at least this far apart (m); inside the ring at least this far within its edge (m). */
const KEEP = { inside: 6, insideApart: 1.3, edge: 10, edgeApart: 2.4, within: 0.5, chest: 1.0 } as const;

/** How much cover a tile has about it: solid tiles and props round it (0–4). */
function cover(map: GameMap, tx: number, ty: number): number {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx !== 0 || dy !== 0) && map.isSolid(tx + dx, ty + dy)) n++;
  for (const o of map.obstacles) if (smath.hypot(o.x - tx - 0.5, o.y - ty - 0.5) < o.r + 1.2) n++;
  return Math.min(4, n);
}

/** The best of `scored` (the highest first), each at least `apart` m from those kept, at most `keep` of them. */
function pick(scored: { p: Spot; score: number }[], apart: number, keep: number): Spot[] {
  scored.sort((a, b) => b.score - a.score || a.p.y - b.p.y || a.p.x - b.p.x);
  const out: Spot[] = [];
  for (const { p } of scored) {
    if (out.length >= keep) break;
    if (out.every((q) => smath.hypot(q.x - p.x, q.y - p.y) >= apart)) out.push(p);
  }
  return out;
}

function planOf(map: GameMap, x: number, y: number, ring: number): RingPlan {
  const grid = botGrid(map);
  const inside: { p: Spot; score: number }[] = [];
  const edge: { p: Spot; score: number }[] = [];
  const best = ring + BEACON_BOTS.edgeOut;
  forTiles(grid, (tx, ty) => {
    const px = tx + 0.5;
    const py = ty + 0.5;
    const d = smath.hypot(px - x, py - y);
    if (d > BEACON_BOTS.edgeFar || !roomFor(map, px, py)) return;
    const out = d > 1e-6 ? smath.atan2(py - y, px - x) : 0;
    if (d <= ring - KEEP.within) inside.push({ p: { x: px, y: py, face: out }, score: cover(map, tx, ty) + 0.2 * d });
    else if (d >= BEACON_BOTS.edgeNear && clearLine(map, px, py, EYE_HEIGHT, x, y, KEEP.chest)) edge.push({ p: { x: px, y: py, face: out + Math.PI }, score: cover(map, tx, ty) - 0.3 * Math.abs(d - best) });
  });
  const ins = pick(inside, KEEP.insideApart, KEEP.inside);
  return { x, y, ring, inside: ins.length > 0 ? ins : [{ x, y, face: 0 }], edge: pick(edge, KEEP.edgeApart, KEEP.edge) };
}

const PLANS = new WeakMap<GameMap, { readonly version: number; readonly plans: readonly RingPlan[] }>();

/** Each beacon spot's plan for the bots (worked out on first use, rebuilt when tiles change; the ring is the map's lantern's). */
export function ringPlans(map: GameMap): readonly RingPlan[] {
  let entry = PLANS.get(map);
  if (!entry || entry.version !== map.version) {
    const ring = BEACONS.get(BEACON_DEFS[0]!.id).ring;
    entry = { version: map.version, plans: beaconSpots(map.data).map((s) => planOf(map, s.x, s.y, ring)) };
    PLANS.set(map, entry);
  }
  return entry.plans;
}

/**
 * The `rank`th edge spot of `plan` for a team whose spawns lie toward (hx, hy): its own side's first (the ring held
 * from the side it comes from), the cover's worth beside it; every one taken, round again. Null: the ring has none.
 */
export function edgeFor(plan: RingPlan, hx: number, hy: number, rank: number): Spot | null {
  const n = plan.edge.length;
  if (n === 0) return null;
  const hd = Math.max(1e-6, smath.hypot(hx - plan.x, hy - plan.y));
  const ux = (hx - plan.x) / hd;
  const uy = (hy - plan.y) / hd;
  const order = plan.edge
    .map((p, i) => {
      const d = Math.max(1e-6, smath.hypot(p.x - plan.x, p.y - plan.y));
      return { i, score: ((p.x - plan.x) * ux + (p.y - plan.y) * uy) / d - i * 0.15 };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i);
  return plan.edge[order[rank % n]!.i]!;
}

/** The `rank`th place inside the ring of `plan` (round again when every one is taken). */
export const insideFor = (plan: RingPlan, rank: number): Spot => plan.inside[rank % plan.inside.length]!;

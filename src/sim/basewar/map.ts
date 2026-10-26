/**
 * What base war asks of a map (its placements: sim/map-placements.ts `hq`, `base`, `pad`, `lane`): each side's HQ
 * spot, its build ground (`base` regions, sim/map-regions.ts), the forward pads, and the lanes — each lane's points in
 * order, a path from group 0's base to group 1's. Read here, never spawned by the map: the mode puts the HQs up and
 * the lanes in as a match begins (sim/basewar/rules.ts). Derived from the map alone: nothing here is state.
 *
 * A map with no `hq` spot for a side has its HQ at the middle of that side's spawns; one with no lanes has none
 * (squads then go nowhere in particular: the units' own rule).
 */
import * as smath from "../../core/smath";
import type { EntityPlacement } from "../map-placements";
import { placementTeam } from "../map-placements";
import { inRegion, regionsOf } from "../map-regions";
import type { MapData } from "../map-types";

/** A point (m). */
export interface Pt {
  readonly x: number;
  readonly y: number;
}

/** A side's HQ spot: where, facing which way. */
export interface HqSpot extends Pt {
  readonly angle: number;
}

/** A pad as the map places it. */
export interface PadSpot extends Pt {
  readonly lane: number;
  readonly order: number;
}

const num = (p: EntityPlacement, key: string, or: number): number => {
  const v = p.params?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : or;
};

/** Spawn group `group`'s HQ spot: the map's `hq` placement for it, else the middle of its spawns facing the map's middle; null: neither. */
export function hqSpot(map: MapData, group: number): HqSpot | null {
  const placed = map.entities.find((p) => p.kind === "hq" && placementTeam(p) === group);
  if (placed) return { x: placed.x, y: placed.y, angle: placed.angle };
  const spawns = map.spawns.filter((s) => s.team === group);
  if (spawns.length === 0) return null;
  const x = spawns.reduce((a, s) => a + s.x, 0) / spawns.length;
  const y = spawns.reduce((a, s) => a + s.y, 0) / spawns.length;
  return { x, y, angle: smath.atan2(map.h / 2 - y, map.w / 2 - x) };
}

/** Is (x, y) on spawn group `group`'s build ground (one of its `base` regions)? */
export const onBase = (map: MapData, group: number, x: number, y: number): boolean => regionsOf(map, "base").some((r) => r.group === group && inRegion(r, x, y));

const PADS = new WeakMap<MapData, readonly PadSpot[]>();

/** The map's forward pads, in its order. */
export function padSpots(map: MapData): readonly PadSpot[] {
  let pads = PADS.get(map);
  if (!pads) {
    pads = map.entities.filter((p) => p.kind === "pad").map((p) => ({ x: p.x, y: p.y, lane: Math.round(num(p, "lane", 0)), order: num(p, "order", 0) }));
    PADS.set(map, pads);
  }
  return pads;
}

const LANES = new WeakMap<MapData, readonly (readonly Pt[])[]>();

/** The map's lanes by index (0 top, 1 mid, 2 bottom): each one's points in order, from group 0's base toward group 1's. */
export function lanePaths(map: MapData): readonly (readonly Pt[])[] {
  let lanes = LANES.get(map);
  if (!lanes) {
    const by: { order: number; at: Pt }[][] = [];
    for (const p of map.entities) {
      if (p.kind !== "lane") continue;
      const lane = Math.round(num(p, "lane", 0));
      if (lane < 0 || lane > 15) continue;
      (by[lane] ??= []).push({ order: num(p, "order", 0), at: { x: p.x, y: p.y } });
    }
    lanes = Array.from(by, (pts) => (pts ?? []).sort((a, b) => a.order - b.order).map((p) => p.at));
    LANES.set(map, lanes);
  }
  return lanes;
}

/** Lane `lane`'s path as side `from`'s HQ sees it: from its own base toward the enemy's (empty: no such lane). */
export function laneFrom(map: MapData, lane: number, from: Pt): readonly Pt[] {
  const path = lanePaths(map)[lane] ?? [];
  if (path.length < 2) return path;
  const a = path[0]!;
  const b = path[path.length - 1]!;
  return smath.hypot(a.x - from.x, a.y - from.y) <= smath.hypot(b.x - from.x, b.y - from.y) ? path : [...path].reverse();
}

/** Where along `path` (0 its start, 1 its end, by length) the point nearest (x, y) lies. */
export function alongPath(path: readonly Pt[], x: number, y: number): number {
  if (path.length < 2) return 0;
  let total = 0;
  let best = Number.POSITIVE_INFINITY;
  let bestAt = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = smath.hypot(dx, dy);
    const u = len > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (len * len))) : 0;
    const d = smath.hypot(a.x + dx * u - x, a.y + dy * u - y);
    if (d < best) {
      best = d;
      bestAt = total + u * len;
    }
    total += len;
  }
  return total > 0 ? bestAt / total : 0;
}

/** How far (m) (x, y) lies from `path`, its nearest point on any leg (Infinity: no path). */
export function offPath(path: readonly Pt[], x: number, y: number): number {
  let best = path.length === 1 ? smath.hypot(path[0]!.x - x, path[0]!.y - y) : Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const u = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
    best = Math.min(best, smath.hypot(a.x + dx * u - x, a.y + dy * u - y));
  }
  return best;
}

/** The lane whose path passes nearest (x, y) (-1: the map has none). */
export function nearestLane(map: MapData, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  let lane = -1;
  lanePaths(map).forEach((path, i) => {
    for (const p of path) {
      const d = smath.hypot(p.x - x, p.y - y);
      if (d < best) {
        best = d;
        lane = i;
      }
    }
  });
  return lane;
}

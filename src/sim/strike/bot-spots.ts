/**
 * What Strike's bots read of a map (docs/plan M6.6): worked out once a map from its regions (sim/strike/map.ts: the
 * sites, the sides' spawns, the callouts) and the tiles a bot walks (sim/bot-nav.ts `botGrid`) — derived, never
 * state, never a map by its id. For each site:
 *
 * - **the way there** from every tile (`dist`, m: sim/strike/bot-field.ts), so "the nearest site" and "how long to
 *   get there" are one lookup;
 * - **its ways in** (sim/strike/bot-ways.ts), and the order each side watches them in: the attackers' ways first (the
 *   nearer a way is to their spawns than to the defenders', the more it is theirs), for a defender holding it; the
 *   defenders' first, for an attacker taking it or holding it after the plant;
 * - **watch spots** for each way in: a standing place a few metres off where an enemy coming that way shows, in the
 *   site or at its edge, with a clear sight of it at eye height and as much cover about it as there is;
 * - **plant spots**: well inside it (the bomb goes down a step ahead), against cover.
 *
 * And for the map: the rotator's post (`mid`: the tile whose farthest site is the nearest by the way there) and each
 * side's spawn centre.
 */
import * as smath from "../../core/smath";
import { botGrid, roomFor } from "../bot-nav";
import type { GameMap } from "../game-map";
import { clearLine } from "../los";
import { inRegion, type Region } from "../map-regions";
import type { WalkGrid } from "../pathfinding";
import { EYE_HEIGHT } from "../types";
import { field, forTiles, type Point } from "./bot-field";
import { waysInto, type Way } from "./bot-ways";
import { sideSpawns, sitesOf, STRIKE_SIDE } from "./map";

export type { Point } from "./bot-field";
export type { Way } from "./bot-ways";

/** A place to stand, and which way to watch from it (rad). */
export interface Spot extends Point {
  readonly face: number;
}

/** How one side holds a site: the ways in it watches, the other side's first, and spots on each, its own side's first. */
export interface Watch {
  /** The ways in (indices into `ways`), the other side's first. */
  readonly order: readonly number[];
  /** Watch spots for each way in (`spots[i]` watches `ways[i]`), the best first. */
  readonly spots: readonly (readonly Spot[])[];
}

export interface SitePlan {
  readonly region: Region;
  /** The way to the site (m) from each tile (row-major; -1: no way). */
  readonly dist: Float64Array;
  readonly ways: readonly Way[];
  /** How each side holds it, by side (STRIKE_SIDE). */
  readonly holds: readonly [attackers: Watch, defenders: Watch];
  /** Where the bomb goes down best, the best first (never empty). */
  readonly plants: readonly Point[];
}

export interface MapPlan {
  readonly sites: readonly SitePlan[];
  /** The rotator's post (null: no site), and which way it watches: toward the attackers' spawns. */
  readonly mid: Point | null;
  readonly midFace: number;
  /** Each side's spawn centre. */
  readonly attackers: Point;
  readonly defenders: Point;
}

/** How spots are chosen (m). */
const SPOTS = {
  /** A watch spot is this far from what it watches, at best this far; at most this far outside the site. */
  near: 4,
  far: 14,
  best: 8,
  outside: 2.5,
  /** Spots of one list are at least this far apart, and so many are kept (watch; plant). */
  apart: 1.5,
  keep: 4,
  plantApart: 2,
  plantKeep: 6,
  /** A plant spot is this far inside its site's edge (the bomb goes down a step ahead of its planter). */
  plantEdge: 1.1,
  /** The height a way is watched at (m). */
  chest: 1.0,
  /** What a metre farther from its own side's spawns costs a watch spot (its cover is worth 0–4), and each other way in that sees it. */
  home: 0.1,
  open: 0.75,
} as const;

/** Two watchers stand at least this far apart (m). */
const APART = 1.5;

/**
 * A watch spot of `site` for side `side`'s `rank`th watcher there: the ways in by its order, in turn, each watcher at
 * a spot of its way apart from those taken by the watchers before it — and from `avoid` (the bomb) —, or, every spot
 * taken, sharing one (null: the site has none).
 *
 * When `crossfire` is true (site anchors holding pre-plant), the first two watchers double up on the primary attacker
 * entrance (`order[0]`) from two spaced angles so they trade together instead of dying 1v4 one by one; rank 2+ covers
 * the secondary entrances.
 */
export function watchSpot(site: SitePlan, side: number, rank: number, avoid?: Point, crossfire = false): Spot | null {
  const { order, spots } = site.holds[side === STRIKE_SIDE.Attackers ? 0 : 1];
  const n = order.length;
  const taken: Point[] = avoid ? [avoid] : [];
  let spot: Spot | null = null;
  for (let r = 0; r <= rank; r++) {
    const start = crossfire && r === 1 ? 0 : r;
    spot = null;
    for (let k = 0; k < n && !spot; k++) spot = spots[order[(start + k) % n]!]!.find((p) => taken.every((q) => smath.hypot(q.x - p.x, q.y - p.y) >= APART)) ?? null;
    for (let k = 0; k < n && !spot; k++) spot = spots[order[(start + k) % n]!]![0] ?? null;
    if (spot) taken.push(spot);
  }
  return spot;
}

const PLANS = new WeakMap<GameMap, { readonly version: number; readonly plan: MapPlan }>();

/** The map's plan for Strike's bots, worked out on first use (rebuilt when tiles change). */
export function mapPlan(map: GameMap): MapPlan {
  let entry = PLANS.get(map);
  if (!entry || entry.version !== map.version) {
    entry = { version: map.version, plan: makePlan(map) };
    PLANS.set(map, entry);
  }
  return entry.plan;
}

/** The way (m) from (x, y) to site plan `p` (where no way is known: half again the straight line). */
export function wayTo(map: GameMap, p: SitePlan, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const d = map.inBounds(tx, ty) ? p.dist[ty * map.w + tx]! : -1;
  return d < 0 ? smath.hypot(p.region.x - x, p.region.y - y) * 1.5 : d;
}

/** The site nearest (x, y) by the way there, other than `skip` (-1: none). */
export function nearestSite(map: GameMap, x: number, y: number, skip = -1): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  mapPlan(map).sites.forEach((p, i) => {
    const d = wayTo(map, p, x, y);
    if (i !== skip && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

function makePlan(map: GameMap): MapPlan {
  const grid = botGrid(map);
  const attackers = spawnCentre(map, STRIKE_SIDE.Attackers);
  const defenders = spawnCentre(map, STRIKE_SIDE.Defenders);
  const fromA = field(grid, spawnTiles(map, grid, STRIKE_SIDE.Attackers));
  const fromD = field(grid, spawnTiles(map, grid, STRIKE_SIDE.Defenders));
  const sites = sitesOf(map.data).map((region) => {
    const inside: number[] = [];
    forTiles(grid, (tx, ty, i) => {
      if (inRegion(region, tx + 0.5, ty + 0.5)) inside.push(i);
    });
    const dist = field(grid, inside);
    const ways = waysInto(map, grid, region, dist, fromA, fromD, [attackers, defenders]);
    // (A way is the more a side's the nearer it is to that side's spawns than to the other's.)
    const lead = (w: Way): number => (Number.isFinite(w.attackers) && Number.isFinite(w.defenders) ? w.attackers - w.defenders : Number.isFinite(w.attackers) ? -1e3 : 1e3);
    const order = (sign: number): number[] => ways.map((_, i) => i).sort((a, b) => sign * (lead(ways[a]!) - lead(ways[b]!)) || a - b);
    const holds: [Watch, Watch] = [
      { order: order(-1), spots: ways.map((w) => watchSpots(map, grid, region, w, ways, fromA)) },
      { order: order(1), spots: ways.map((w) => watchSpots(map, grid, region, w, ways, fromD)) },
    ];
    return { region, dist, ways, holds, plants: plantSpots(map, grid, region) };
  });
  const mid = midPost(map, grid, sites, fromA, fromD);
  const midFace = mid ? smath.atan2(attackers.y - mid.y, attackers.x - mid.x) : 0;
  return { sites, mid, midFace, attackers, defenders };
}

/** A side's spawn tiles that a bot walks. */
function spawnTiles(map: GameMap, grid: WalkGrid, side: number): number[] {
  const out: number[] = [];
  for (const s of sideSpawns(map.data, side)) {
    const tx = Math.floor(s.x);
    const ty = Math.floor(s.y);
    if (map.inBounds(tx, ty) && grid.isWalkable(tx, ty)) out.push(ty * grid.w + tx);
  }
  return out;
}

/** The middle of a side's spawns (the map's middle: it has none). */
function spawnCentre(map: GameMap, side: number): Point {
  const all = sideSpawns(map.data, side);
  if (all.length === 0) return { x: map.w / 2, y: map.h / 2 };
  return { x: all.reduce((n, s) => n + s.x, 0) / all.length, y: all.reduce((n, s) => n + s.y, 0) / all.length };
}

/** How much cover a tile has about it: solid tiles and props round it (0–4). */
function cover(map: GameMap, tx: number, ty: number): number {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx !== 0 || dy !== 0) && map.isSolid(tx + dx, ty + dy)) n++;
  for (const o of map.obstacles) if (smath.hypot(o.x - tx - 0.5, o.y - ty - 0.5) < o.r + 1.2) n++;
  return Math.min(4, n);
}

/** Is (x, y) in region `r`, or within `m` m outside it? */
function nearRegion(r: Region, x: number, y: number, m: number): boolean {
  const dx = x - r.x;
  const dy = y - r.y;
  if (r.radius > 0) return smath.hypot(dx, dy) <= r.radius + m;
  return Math.abs(dx * r.ux + dy * r.uy) <= r.halfLength + m && Math.abs(dy * r.ux - dx * r.uy) <= r.halfWidth + m;
}

/** The best of `scored` (the highest first), each at least `apart` m from those kept, at most `keep` of them. */
function pick<T extends Point>(scored: { p: T; score: number }[], apart: number, keep: number): T[] {
  scored.sort((a, b) => b.score - a.score || a.p.y - b.p.y || a.p.x - b.p.x);
  const out: T[] = [];
  for (const { p } of scored) {
    if (out.length >= keep) break;
    if (out.every((q) => smath.hypot(q.x - p.x, q.y - p.y) >= apart)) out.push(p);
  }
  return out;
}

/**
 * Watch spots on way `way` into region `r` (see the header), for the side whose spawns are `home` away (a field): the
 * nearer its own side, the better — it gets there first, and has its friends behind it —, and the fewer of the other
 * ways in (`all`) that see it, the better: it holds one angle, not all of them at once. None, where nothing sees it.
 */
function watchSpots(map: GameMap, grid: WalkGrid, r: Region, way: Way, all: readonly Way[], home: Float64Array): Spot[] {
  const scored: { p: Spot; score: number }[] = [];
  forTiles(grid, (tx, ty, i) => {
    const x = tx + 0.5;
    const y = ty + 0.5;
    if (!nearRegion(r, x, y, SPOTS.outside) || !roomFor(map, x, y)) return;
    const d = smath.hypot(way.lx - x, way.ly - y);
    if (d < SPOTS.near || d > SPOTS.far || !clearLine(map, x, y, EYE_HEIGHT, way.lx, way.ly, SPOTS.chest)) return;
    const back = home[i]! < 0 ? 0 : SPOTS.home * home[i]!;
    let seen = 0;
    for (const o of all) if (o !== way && smath.hypot(o.lx - x, o.ly - y) <= SPOTS.far && clearLine(map, x, y, EYE_HEIGHT, o.lx, o.ly, SPOTS.chest)) seen++;
    const score = cover(map, tx, ty) - 0.25 * Math.abs(d - SPOTS.best) + (inRegion(r, x, y) ? 0.5 : 0) - back - SPOTS.open * seen;
    scored.push({ p: { x, y, face: smath.atan2(way.ly - y, way.lx - x) }, score });
  });
  return pick(scored, SPOTS.apart, SPOTS.keep);
}

/** Plant spots in region `r` (see the header): its middle, if nothing qualifies. */
function plantSpots(map: GameMap, grid: WalkGrid, r: Region): Point[] {
  const e = SPOTS.plantEdge;
  const scored: { p: Point; score: number }[] = [];
  forTiles(grid, (tx, ty) => {
    const x = tx + 0.5;
    const y = ty + 0.5;
    if (!inRegion(r, x - e, y) || !inRegion(r, x + e, y) || !inRegion(r, x, y - e) || !inRegion(r, x, y + e) || !roomFor(map, x, y)) return;
    scored.push({ p: { x, y }, score: cover(map, tx, ty) - 0.05 * smath.hypot(x - r.x, y - r.y) });
  });
  const out = pick(scored, SPOTS.plantApart, SPOTS.plantKeep);
  return out.length > 0 ? out : [{ x: r.x, y: r.y }];
}

/**
 * The rotator's post: a covered tile on the defenders' half of the map whose farthest site is nearest by the way there,
 * so the mid rotator holds safely from CT-side cover instead of standing exposed in the middle of an open lane.
 */
function midPost(map: GameMap, grid: WalkGrid, sites: readonly SitePlan[], fromA: Float64Array, fromD: Float64Array): Point | null {
  if (sites.length === 0) return null;
  let best: Point | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let fallback: Point | null = null;
  let fallbackScore = Number.POSITIVE_INFINITY;
  forTiles(grid, (tx, ty, i) => {
    let worst = 0;
    let sum = 0;
    for (const p of sites) {
      const d = p.dist[i]!;
      if (d < 0) return;
      worst = Math.max(worst, d);
      sum += d;
    }
    const x = tx + 0.5;
    const y = ty + 0.5;
    if (!roomFor(map, x, y)) return;
    const cov = cover(map, tx, ty);
    const score = worst + sum * 0.15 - cov * 1.6;
    if (score < fallbackScore - 1e-6) {
      fallback = { x, y };
      fallbackScore = score;
    }
    const dA = fromA[i]!;
    const dD = fromD[i]!;
    // Prefer a defender-side covered post so the rotator holds mid safely and rotates through defender territory.
    if (dD < 0 || (dA >= 0 && dD > dA - 6) || cov < 1) return;
    if (score < bestScore - 1e-6) {
      best = { x, y };
      bestScore = score;
    }
  });
  return best ?? fallback;
}

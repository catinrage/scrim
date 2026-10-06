/**
 * A site's ways in, for Strike's bots (sim/strike/bot-spots.ts): where the shortest ways to it from the map's named
 * places round it (its callouts: sim/map-regions.ts) and from both sides' spawns cross onto it — a door, a ramp's
 * head, a window, an open side —, each with the place a little way back along it that an enemy coming that way shows
 * at first (`lx`, `ly`: what a watch on it looks at), and how far it is from either side's spawns.
 *
 * A map with no callouts near a site still has ways in: the runs of its edge where floor inside meets floor outside,
 * a long run cut into stretches by the way they face from its centre.
 */
import * as smath from "../../core/smath";
import type { GameMap } from "../game-map";
import { inRegion, regionsOf, type Region } from "../map-regions";
import { nearestWalkable, type WalkGrid } from "../pathfinding";
import { centreOf, descend, forTiles, STEPS, type Point } from "./bot-field";

/** A way into a site (see the header): where it crosses onto it, where an enemy coming along it shows (m), and the way to it from each side's spawns (m; Infinity: none). */
export interface Way extends Point {
  readonly lx: number;
  readonly ly: number;
  readonly attackers: number;
  readonly defenders: number;
}

const WAYS = {
  /** Places farther than this from the site by the way there (m) bring no way in of their own. */
  reach: 40,
  /** Two crossings this near (m) are one way in. */
  merge: 3,
  /** What a watch looks at: this many tiles back along the way from where it crosses. */
  back: 4,
  /** A run of the edge longer than this (tiles) is cut into stretches, by SECTORS of the way they face. */
  longRun: 8,
  sectors: 8,
} as const;

/**
 * The ways into `site` (see the header): `dist`, the way to it from every tile; `fromA` and `fromD`, the way from
 * each side's spawns; `spawns`, both sides' spawn centres.
 */
export function waysInto(map: GameMap, grid: WalkGrid, site: Region, dist: Float64Array, fromA: Float64Array, fromD: Float64Array, spawns: readonly Point[]): Way[] {
  const w = grid.w;
  const far = (f: Float64Array, i: number): number => (f[i]! < 0 ? Number.POSITIVE_INFINITY : f[i]!);
  const sources = [...spawns, ...regionsOf(map.data, "callout").filter((c) => !inRegion(site, c.x, c.y))];
  const out: Way[] = [];
  for (const p of sources) {
    const start = nearestWalkable(grid, Math.floor(p.x), Math.floor(p.y));
    if (!start) continue;
    const from = start.y * w + start.x;
    if (dist[from]! <= 0 || dist[from]! > WAYS.reach) continue;
    const path = descend(grid, dist, from);
    const last = path[path.length - 1];
    if (last === undefined || dist[last] !== 0) continue;
    const at = centreOf(last, w);
    const look = centreOf(path[Math.max(0, path.length - 1 - WAYS.back)]!, w);
    const same = out.findIndex((q) => smath.hypot(q.x - at.x, q.y - at.y) < WAYS.merge);
    const way = { x: at.x, y: at.y, lx: look.x, ly: look.y, attackers: far(fromA, last), defenders: far(fromD, last) };
    if (same < 0) out.push(way);
    else out[same] = { ...out[same]!, attackers: Math.min(out[same]!.attackers, way.attackers), defenders: Math.min(out[same]!.defenders, way.defenders) };
  }
  if (out.length > 0) return out;
  return edgeRuns(grid, site).map((i) => {
    const at = centreOf(i, w);
    const outward = smath.atan2(at.y - site.y, at.x - site.x);
    return { ...at, lx: at.x + smath.cos(outward) * WAYS.back, ly: at.y + smath.sin(outward) * WAYS.back, attackers: far(fromA, i), defenders: far(fromD, i) };
  });
}

/** The edge of `site`, in runs (see the header): each run's tile nearest its middle. */
function edgeRuns(grid: WalkGrid, site: Region): number[] {
  const { w, h } = grid;
  const edge = new Uint8Array(w * h);
  forTiles(grid, (tx, ty, i) => {
    if (!inRegion(site, tx + 0.5, ty + 0.5)) return;
    for (const [dx, dy] of STEPS.slice(0, 4)) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && grid.isWalkable(nx, ny) && !inRegion(site, nx + 0.5, ny + 0.5)) edge[i] = 1;
    }
  });
  const out: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (edge[i] !== 1) continue;
    const run = flood(edge, w, h, i);
    for (const part of run.length > WAYS.longRun ? bySector(run, w, site) : [run]) out.push(middleOf(part, w));
  }
  return out;
}

/** The tiles of `edge` that touch tile `start` (eight ways round), marked taken. */
function flood(edge: Uint8Array, w: number, h: number, start: number): number[] {
  const run: number[] = [];
  const stack = [start];
  edge[start] = 2;
  while (stack.length > 0) {
    const i = stack.pop()!;
    run.push(i);
    const tx = i % w;
    const ty = (i - tx) / w;
    for (const [dx, dy] of STEPS) {
      const nx = tx + dx;
      const ny = ty + dy;
      const j = ny * w + nx;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && edge[j] === 1) {
        edge[j] = 2;
        stack.push(j);
      }
    }
  }
  return run.sort((a, b) => a - b);
}

/** A long run cut by the way each tile faces from the site's centre. */
function bySector(run: readonly number[], w: number, site: Region): number[][] {
  const groups = new Map<number, number[]>();
  for (const i of run) {
    const c = centreOf(i, w);
    const k = Math.floor(((smath.atan2(c.y - site.y, c.x - site.x) + Math.PI) / (2 * Math.PI)) * WAYS.sectors) % WAYS.sectors;
    const g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  }
  return [...groups.keys()].sort((a, b) => a - b).map((k) => groups.get(k)!);
}

/** The tile of `run` nearest its middle. */
function middleOf(run: readonly number[], w: number): number {
  let sx = 0;
  let sy = 0;
  for (const i of run) {
    const c = centreOf(i, w);
    sx += c.x;
    sy += c.y;
  }
  const cx = sx / run.length;
  const cy = sy / run.length;
  let best = run[0]!;
  let bestD = Number.POSITIVE_INFINITY;
  for (const i of run) {
    const c = centreOf(i, w);
    const d = smath.hypot(c.x - cx, c.y - cy);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/**
 * What the tests of Dust Strike share (not a test file): the map parsed, the
 * grid the bots walk, each side's spawns, and the measure of a way — the
 * length of the path a bot plans (`botGrid` + A*), run at a rifle's pace.
 */
import { DUST_STRIKE, SIDE, SITES, type SiteName } from "../src/maps/dust-strike";
import { botGrid } from "../src/sim/bot-nav";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { REGION_KINDS } from "../src/sim/map-regions";
import type { MapData } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";

export const data: MapData = parseMap(DUST_STRIKE);
export const map = new GameMap(data);
export const grid = botGrid(map);

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A rifle's run (m/s): what the timings are counted at. */
export const RUN = 4.7;
/** What a timing may be off its window by (s). */
export const TOLERANCE = 0.5;

export const tile = (p: Point) => ({ tx: Math.floor(p.x), ty: Math.floor(p.y) });
export const within = (p: Point, r: Box): boolean => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1;
export const centre = (r: Box): Point => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
const spawnsOf = (team: number) => data.spawns.filter((s) => s.team === team);
export const attackers = spawnsOf(SIDE.attackers);
export const defenders = spawnsOf(SIDE.defenders);
/** What stands on the map: its placements that are no region (a region is ground marked out, not a thing). */
export const things = data.entities.filter((e) => !(REGION_KINDS as readonly string[]).includes(e.kind));
/** Is (x, y) inside a blocking prop's circle, grown by `pad`? */
export const inProp = (x: number, y: number, pad = 0): boolean => map.obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + pad);
export const tilesOf = (r: Box): Point[] => {
  const out: Point[] = [];
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) out.push({ x, y });
  return out;
};

/** The way a bot would go from a to b (m): its A* path's length, or NaN when there is none. */
export function walk(a: Point, b: Point): number {
  const path = findPath(grid, tile(a).tx, tile(a).ty, tile(b).tx, tile(b).ty, data.w * data.h);
  if (!path) return NaN;
  let length = 0;
  let px = tile(a).tx + 0.5;
  let py = tile(a).ty + 0.5;
  for (const p of path) {
    length += Math.hypot(p.x - px, p.y - py);
    px = p.x;
    py = p.y;
  }
  return length;
}

/** Seconds from a to b at a run. */
export const run = (a: Point, b: Point): number => walk(a, b) / RUN;
export const mean = (xs: readonly number[]): number => xs.reduce((n, x) => n + x, 0) / xs.length;
/** A side's time to a point: the mean over its spawns. */
export const sideTo = (side: readonly Point[], to: Point): number => mean(side.map((s) => run(s, to)));
export const siteCentre = (s: SiteName): Point => centre(SITES[s]);

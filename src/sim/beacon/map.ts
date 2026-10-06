/**
 * What Beacon asks of a map: its beacon spots — placements of kind `beacon` (sim/map-placements.ts), five to seven
 * over its middle ground, none in a spawn yard — and the two sides' spawns (groups 0 and 1). Read here, never
 * spawned by the map: the mode puts a lantern on each spot as a match begins (sim/beacon/cycle.ts).
 *
 * Besides where they are, how fair each is (`spotWays`): the way to it (m) from either side's spawns, walked over the
 * tiles a bot walks (sim/bot-nav.ts `botGrid`) — derived from the map, never state. The next spot is chosen the fairer
 * the likelier (sim/beacon/cycle.ts).
 *
 * `beaconMapProblems` says what a map lacks to be played on (an empty list: nothing): the test of a map made for
 * Beacon holds it to that.
 */
import * as smath from "../../core/smath";
import { botGrid } from "../bot-nav";
import type { GameMap } from "../game-map";
import { placeAt } from "../map-regions";
import { SOLID, type MapData } from "../map-types";
import { field } from "../strike/bot-field";
import { BEACON_SPOT } from "./types";

/** A beacon spot: its place among the map's spots, where it is, and what the HUD calls it ("" — nowhere named). */
export interface BeaconSpot {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly name: string;
}

/** What a map made for Beacon has, at the least and at the most: spots, how far apart (m), how far from any spawn (m), and the open floor round each (m). */
export const BEACON_MAP = { fewest: 5, most: 7, apart: 10, fromSpawn: 14, clear: 1.5 } as const;

const SPOTS = new WeakMap<MapData, readonly BeaconSpot[]>();

/** The map's beacon spots, in its order (read once: a map's data never changes). */
export function beaconSpots(map: MapData): readonly BeaconSpot[] {
  let spots = SPOTS.get(map);
  if (spots) return spots;
  const out: BeaconSpot[] = [];
  for (const p of map.entities) {
    if (p.kind !== BEACON_SPOT) continue;
    const own = typeof p.params?.name === "string" ? p.params.name.trim() : "";
    out.push({ index: out.length, x: p.x, y: p.y, name: own !== "" ? own : (placeAt(map, p.x, p.y)?.name ?? "") });
  }
  spots = out;
  SPOTS.set(map, spots);
  return spots;
}

/** Spot `i` of the map (undefined: none such). */
export const spotOf = (map: MapData, i: number): BeaconSpot | undefined => (i >= 0 ? beaconSpots(map)[i] : undefined);

/** The way to each spot (m) from either side's spawns (Infinity: no way there), by spot. */
export interface SpotWays {
  readonly fromA: readonly number[];
  readonly fromB: readonly number[];
}

const WAYS = new WeakMap<GameMap, SpotWays>();

/** The tiles of spawn group `group` that a bot walks. */
function spawnTiles(map: GameMap, group: number): number[] {
  const grid = botGrid(map);
  const out: number[] = [];
  for (const s of map.data.spawns) {
    if (s.team !== group) continue;
    const tx = Math.floor(s.x);
    const ty = Math.floor(s.y);
    if (map.inBounds(tx, ty) && grid.isWalkable(tx, ty)) out.push(ty * grid.w + tx);
  }
  return out;
}

/** The way to (x, y) in `f` (a field over the map's tiles): its own tile's, else the best of the tiles round it (Infinity: none). */
function wayAt(map: GameMap, f: Float64Array, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!map.inBounds(tx + dx, ty + dy)) continue;
      const d = f[(ty + dy) * map.w + tx + dx]!;
      if (d >= 0) best = Math.min(best, d + (dx !== 0 || dy !== 0 ? 1 : 0));
    }
  }
  return best;
}

/** How far each spot is from either side's spawns, by the way there (worked out once a map). */
export function spotWays(map: GameMap): SpotWays {
  let ways = WAYS.get(map);
  if (ways) return ways;
  const grid = botGrid(map);
  const a = field(grid, spawnTiles(map, 0));
  const b = field(grid, spawnTiles(map, 1));
  const spots = beaconSpots(map.data);
  ways = { fromA: spots.map((s) => wayAt(map, a, s.x, s.y)), fromB: spots.map((s) => wayAt(map, b, s.x, s.y)) };
  WAYS.set(map, ways);
  return ways;
}

/** How unfair spot `i` is: the difference (m) between the ways to it from the two sides' spawns (Infinity: one has none). */
export function unfairness(map: GameMap, i: number): number {
  const w = spotWays(map);
  const a = w.fromA[i] ?? Number.POSITIVE_INFINITY;
  const b = w.fromB[i] ?? Number.POSITIVE_INFINITY;
  return Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) : Number.POSITIVE_INFINITY;
}

/** Is every tile whose centre lies within `r` of (x, y) open floor, not roofed? */
function openRound(map: GameMap, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (smath.hypot(tx + 0.5 - x, ty + 0.5 - y) > r) continue;
      if (!map.inBounds(tx, ty) || map.data.solid[ty * map.w + tx] !== SOLID.Floor || map.isCovered(tx, ty)) return false;
    }
  }
  return true;
}

/**
 * What the map lacks to be played on, in words (an empty list: nothing): BEACON_MAP's count of spots; each on open
 * floor under open sky with room round it, as far as BEACON_MAP says from every spawn and from every other spot, and
 * reached from both sides' spawns; both sides with spawns.
 */
export function beaconMapProblems(map: GameMap): string[] {
  const out: string[] = [];
  const spots = beaconSpots(map.data);
  if (spots.length < BEACON_MAP.fewest || spots.length > BEACON_MAP.most) out.push(`the map has ${spots.length} beacon spots: ${BEACON_MAP.fewest} to ${BEACON_MAP.most} are wanted`);
  for (const group of [0, 1]) if (!map.data.spawns.some((s) => s.team === group)) out.push(`spawn group ${group} has no spawns`);
  const ways = spotWays(map);
  for (const s of spots) {
    const at = `spot ${s.index}${s.name ? ` (${s.name})` : ""} at (${s.x}, ${s.y})`;
    if (!openRound(map, s.x, s.y, BEACON_MAP.clear)) out.push(`${at}: not open floor under open sky ${BEACON_MAP.clear} m round`);
    const spawn = map.data.spawns.find((p) => smath.hypot(p.x - s.x, p.y - s.y) < BEACON_MAP.fromSpawn);
    if (spawn) out.push(`${at}: in a spawn yard (a spawn at (${spawn.x}, ${spawn.y}))`);
    for (const o of spots) if (o.index > s.index && smath.hypot(o.x - s.x, o.y - s.y) < BEACON_MAP.apart) out.push(`${at}: spot ${o.index} is nearer than ${BEACON_MAP.apart} m`);
    if (!Number.isFinite(ways.fromA[s.index]!) || !Number.isFinite(ways.fromB[s.index]!)) out.push(`${at}: one side's spawns have no way there`);
  }
  return out;
}

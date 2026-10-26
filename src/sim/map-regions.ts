/**
 * The regions a map marks out (docs/plan M6: Strike's map vocabulary): the
 * ground a side may buy on, an objective's site, a named place. A map places
 * each as an `EntityPlacement` (sim/map-placements.ts PLACEMENT_KINDS:
 * `buy-zone`, `site`, `callout`) — with the map builder, `b.entity(kind, x, y,
 * angle, params)`, as the Depot places Heist's safe and way out — and the
 * rules, the bots and the HUD read them here: nothing is spawned for one,
 * so a region is the map's alone (no state, nothing to snapshot).
 *
 * What a map made for Strike places:
 *
 * | what             | how                                                                          |
 * | ---------------- | ---------------------------------------------------------------------------- |
 * | a side's spawn   | a `spawn` marker of its group (`b.spawn(group, x, y, angle)`): 0 the          |
 * |                  | attackers', 1 the defenders'. Five a side at least; six leave one to spare.   |
 * | a buy zone       | `buy-zone`, `params.team` the group it is for (absent: either side's)         |
 * | a site           | `site`, `params.name` ("A", "B")                                              |
 * | a named place    | `callout`, `params.name` ("Long", "Mid doors")                                |
 * | a flag's base    | `flag`, `params.team` the group whose flag stands there (Capture the Flag:   |
 * |                  | sim/ctf/map.ts) — its stand the placement's point, its ground where a capture  |
 * |                  | counts                                                                        |
 * | a build ground   | `base`, `params.team` the group that builds there (base war: sim/basewar/)    |
 *
 * A region's ground: a box `params.w` m long (along the placement's angle)
 * and `params.h` m wide, centred on the placement; or, with neither, a disc
 * of `params.radius` m (absent: REGION_RADIUS for its kind). A point is in it
 * by its place on the plan alone — walls, roofs and heights are the rules'
 * to ask of the map.
 *
 * The sides swap at the half; the regions do not: a buy zone is its group's,
 * and the team that spawns at that group's markers now is the one that buys
 * there (sim/teams/teams.ts `spawnGroupOf`).
 *
 * `regionProblems` says what is wrong with a map's regions (a shape that is
 * no shape, a site with no name, two sites of one name): a map's test holds
 * its map to an empty list.
 */
import * as smath from "../core/smath";
import type { EntityPlacement } from "./map-placements";
import { SOLID, type MapData } from "./map-types";

/** The placement kinds that are regions. */
export const REGION_KINDS = ["buy-zone", "site", "callout", "flag", "base"] as const;
export type RegionKind = (typeof REGION_KINDS)[number];

/** A region's radius when its placement gives it no shape (m), by kind. */
export const REGION_RADIUS: Readonly<Record<RegionKind, number>> = { "buy-zone": 6, site: 5, callout: 4, flag: 2.5, base: 12 };

/** No group: a region that is either side's (a buy zone with no `team`; every site, every callout). */
export const ANY_GROUP = -1;

export interface Region {
  readonly kind: RegionKind;
  /** Its place among the map's regions of its kind, in the map's order. */
  readonly index: number;
  /** What it is called (`params.name`): a site's "A", a callout's "Long"; "" for one with none (a buy zone). */
  readonly name: string;
  /** The spawn group of the side it is for (`params.team`; ANY_GROUP: either's). */
  readonly group: number;
  /** Its centre (m). */
  readonly x: number;
  readonly y: number;
  /** A box: the way its length runs (a unit vector), half its length and half its width (m); a disc: 0, 0. */
  readonly ux: number;
  readonly uy: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  /** A disc's radius (m; 0: a box). */
  readonly radius: number;
  /** Its ground (m²): of several over a point, the smallest is the place. */
  readonly area: number;
}

const isKind = (kind: string): kind is RegionKind => (REGION_KINDS as readonly string[]).includes(kind);
const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** A placement as a region; `index`: its place among its kind's. */
function regionOf(p: EntityPlacement, kind: RegionKind, index: number): Region {
  const params = p.params ?? {};
  const name = typeof params.name === "string" ? params.name.trim() : "";
  const team = params.team;
  const group = typeof team === "number" && Number.isInteger(team) && team >= 0 ? team : ANY_GROUP;
  const boxed = positive(params.w) && positive(params.h);
  const halfLength = boxed ? (params.w as number) / 2 : 0;
  const halfWidth = boxed ? (params.h as number) / 2 : 0;
  const radius = boxed ? 0 : positive(params.radius) ? params.radius : REGION_RADIUS[kind];
  const area = boxed ? 4 * halfLength * halfWidth : Math.PI * radius * radius;
  return { kind, index, name, group, x: p.x, y: p.y, ux: smath.cos(p.angle), uy: smath.sin(p.angle), halfLength, halfWidth, radius, area };
}

type Regions = Readonly<Record<RegionKind, readonly Region[]>>;

/** Each map's regions, read once (a map's data never changes). */
const READ = new WeakMap<MapData, Regions>();

function read(map: MapData): Regions {
  let regions = READ.get(map);
  if (regions) return regions;
  const out: Record<RegionKind, Region[]> = { "buy-zone": [], site: [], callout: [], flag: [], base: [] };
  for (const p of map.entities) if (isKind(p.kind)) out[p.kind].push(regionOf(p, p.kind, out[p.kind].length));
  regions = out;
  READ.set(map, regions);
  return regions;
}

/** The map's regions of `kind`, in the map's order. */
export const regionsOf = (map: MapData, kind: RegionKind): readonly Region[] => read(map)[kind];

/** Is the point (x, y) on region `r`'s ground? */
export function inRegion(r: Readonly<Region>, x: number, y: number): boolean {
  const dx = x - r.x;
  const dy = y - r.y;
  if (r.radius > 0) return dx * dx + dy * dy <= r.radius * r.radius;
  return Math.abs(dx * r.ux + dy * r.uy) <= r.halfLength && Math.abs(dy * r.ux - dx * r.uy) <= r.halfWidth;
}

/**
 * The region of `kind` the point (x, y) is in — of several, the smallest; the first in the map's order among equals —
 * or null: none. `group`: only regions that group may use (its own, and either side's).
 */
export function regionAt(map: MapData, kind: RegionKind, x: number, y: number, group = ANY_GROUP): Region | null {
  let best: Region | null = null;
  for (const r of regionsOf(map, kind)) {
    if (group !== ANY_GROUP && r.group !== ANY_GROUP && r.group !== group) continue;
    if (inRegion(r, x, y) && (!best || r.area < best.area)) best = r;
  }
  return best;
}

/** The site called `name` (as the map wrote it, whatever its case), or null. */
export function siteNamed(map: MapData, name: string): Region | null {
  const wanted = name.trim().toLowerCase();
  return regionsOf(map, "site").find((r) => r.name.toLowerCase() === wanted) ?? null;
}

/**
 * Where the point (x, y) is, as the map names its places: the callout it is in (the smallest of several), else the
 * site it is in, else null — nowhere the map has a name for. Whoever prints it words it (a site's "A" is "Site A").
 */
export const placeAt = (map: MapData, x: number, y: number): Region | null => regionAt(map, "callout", x, y) ?? regionAt(map, "site", x, y);

/** A point of region `r`'s ground, by where it lies across it: (u, v) in −1..1 along its length and its width (a disc: its two axes). */
export function regionPoint(r: Readonly<Region>, u: number, v: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const along = u * (r.radius > 0 ? r.radius : r.halfLength);
  const across = v * (r.radius > 0 ? r.radius : r.halfWidth);
  out.x = r.x + r.ux * along - r.uy * across;
  out.y = r.y + r.uy * along + r.ux * across;
  return out;
}

/**
 * What is wrong with the map's regions, in words (an empty list: nothing): a shape that is half given or no number,
 * a region off the map or with no open floor at all, a site or a callout with no name, two sites of one name, a
 * `team` that is no spawn group of the map.
 */
export function regionProblems(map: MapData): string[] {
  const out: string[] = [];
  const groups = new Set(map.spawns.map((s) => s.team as number));
  const names = new Map<string, number>();
  for (const p of map.entities) {
    if (!isKind(p.kind)) continue;
    const at = `${p.kind} at (${p.x}, ${p.y})`;
    const params = p.params ?? {};
    const shaped = params.w !== undefined || params.h !== undefined;
    if (shaped && !(positive(params.w) && positive(params.h))) out.push(`${at}: a box needs both w and h, each above 0`);
    if (params.radius !== undefined && !positive(params.radius)) out.push(`${at}: its radius is not a length`);
    if (shaped && params.radius !== undefined) out.push(`${at}: a box (w, h) or a disc (radius), not both`);
    const r = regionOf(p, p.kind, 0);
    if (!openGround(map, r)) out.push(`${at}: none of its ground is open floor`);
    if ((p.kind === "site" || p.kind === "callout") && r.name === "") out.push(`${at}: it has no name (params.name)`);
    if (params.team !== undefined && (r.group === ANY_GROUP || !groups.has(r.group))) out.push(`${at}: team ${String(params.team)} is no spawn group of the map`);
    if (p.kind === "site" && r.name !== "") {
      const key = r.name.toLowerCase();
      names.set(key, (names.get(key) ?? 0) + 1);
      if (names.get(key) === 2) out.push(`two sites are called "${r.name}"`);
    }
  }
  return out;
}

/** Does any open tile's centre lie on region `r`'s ground? */
function openGround(map: MapData, r: Readonly<Region>): boolean {
  const reach = r.radius > 0 ? r.radius : smath.hypot(r.halfLength, r.halfWidth);
  const x0 = Math.max(0, Math.floor(r.x - reach));
  const x1 = Math.min(map.w - 1, Math.floor(r.x + reach));
  const y0 = Math.max(0, Math.floor(r.y - reach));
  const y1 = Math.min(map.h - 1, Math.floor(r.y + reach));
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (map.solid[ty * map.w + tx] === SOLID.Floor && inRegion(r, tx + 0.5, ty + 0.5)) return true;
  return false;
}

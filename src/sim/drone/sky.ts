/**
 * Seeing down from the sky (docs/tracks/drone.md): what a drone's camera sees of the ground, and what its radio
 * passes through. Everything the line rule (sim/hitscan.ts `traceLine`) knows, and what only matters from above:
 *
 * - **roofs**: a covered tile (an arcade's roof, a tunnel, an awning: `TILE_FLAG.Covered`) hides what stands under
 *   it — the line from above meets the roof (COVERED_ROOF_HEIGHT) before it reaches anyone below it;
 * - **canopies**: a palm's crown, a disc of fronds at the top of its trunk, leaned as the trunk leans — the client
 *   draws the same crown (client/world-props.ts `palmTop`, `palmCrown`; render/glsl/palm.ts `palmLean`), and the
 *   test holds them together; its dense heart hides what is under it (its ragged fronds, at the rim, do not);
 * - **smoke**: a dense cloud hides what stands in it from above (the line's last stretch, below the cloud's top).
 *
 * Canopies are derived from the map (never state): built once per map and kept.
 */
import * as smath from "../../core/smath";
import type { GameMap } from "../game-map";
import { TILES_ONLY } from "../hitscan";
import { clearLine, denseLength, SMOKE_SEE_DEPTH, smokeChord } from "../los";
import { SMOKE_BLOCKS_SIGHT, smokeExtent, type SmokeExtent } from "../smoke";
import { COVERED_ROOF_HEIGHT, type PropPlacement } from "../map-types";
import type { SmokeCloud } from "../state";

/** A palm's crown as a line meets it: a disc at `z`, of radius `r`, centred at (x, y). */
export interface Canopy {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
}

/** Share of a crown's radius that hides what is under it (the rest is the ragged tips of its fronds). */
export const CROWN_DENSE = 0.78;
/** How tall a dense smoke cloud stands (m): a line from above is in it only below this. */
export const SMOKE_TOP = 3;
/** Steps along a line's last stretch under the roofs' height (m) when looking for a roof over it. */
const ROOF_STEP = 0.25;

const TAU = Math.PI * 2;
const fract = (v: number): number => v - Math.floor(v);

/** Height of a palm's crown above the floor (m): client/world-props.ts `palmTop`. */
export const palmTop = (p: Pick<PropPlacement, "seed" | "scale">): number => (3.7 + p.seed * 1.1) * p.scale;
/** Radius of a palm's crown (m): client/world-props.ts `palmCrown`. */
export const palmCrown = (p: Pick<PropPlacement, "seed" | "scale">): number => (1.55 + ((p.seed * 7.3) % 1) * 0.45) * p.scale;

/** Where a palm's trunk leans to at crown height (m, from its base): render/glsl/palm.ts `palmLean`. */
export function palmLean(seed: number, out = { x: 0, y: 0 }): { x: number; y: number } {
  const a = fract(seed * 7.13) * TAU;
  const r = 0.3 + 0.45 * fract(seed * 3.31);
  out.x = smath.cos(a) * r;
  out.y = smath.sin(a) * r;
  return out;
}

const cache = new WeakMap<GameMap, readonly Canopy[]>();
const lean = { x: 0, y: 0 };

/** The map's canopies (its palms' crowns, where they hang still), built once. */
export function canopiesOf(map: GameMap): readonly Canopy[] {
  let list = cache.get(map);
  if (!list) {
    const out: Canopy[] = [];
    for (const p of map.data.props) {
      if (p.kind !== "palm") continue;
      palmLean(p.seed, lean);
      out.push({ x: p.x + lean.x * p.scale, y: p.y + lean.y * p.scale, z: palmTop(p), r: palmCrown(p) * CROWN_DENSE });
    }
    list = out;
    cache.set(map, list);
  }
  return list;
}

/** A covered tile's roof lies over (x, y): the tile is covered and open floor (a solid reaches the roof itself). */
export function roofOver(map: GameMap, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return map.isCovered(tx, ty) && map.heightAt(tx, ty) < COVERED_ROOF_HEIGHT;
}

/**
 * The line from (ax, ay, az), up high, down to (bx, by, bz) is clear from the sky: the line rule over the tiles, no
 * roof over its last stretch (where it runs under the roofs' height), no palm's crown across it, no dense smoke round
 * its end. `az` ≥ `bz`.
 */
export function skyClear(map: GameMap, smokes: readonly SmokeCloud[], ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  if (!clearLine(map, ax, ay, az, bx, by, bz, TILES_ONLY)) return false;
  const drop = az - bz;
  const dx = bx - ax;
  const dy = by - ay;
  // The stretch under the roofs: from where the line comes down through their height to its end.
  if (bz < COVERED_ROOF_HEIGHT) {
    const from = drop > 1e-6 ? Math.max(0, (COVERED_ROOF_HEIGHT - az) / -drop) : 0;
    const len = smath.hypot(dx, dy) * (1 - from);
    const steps = Math.max(1, Math.ceil(len / ROOF_STEP));
    for (let i = 0; i <= steps; i++) {
      const t = from + ((1 - from) * i) / steps;
      if (roofOver(map, ax + dx * t, ay + dy * t)) return false;
    }
  }
  for (const c of canopiesOf(map)) {
    if (c.z >= az || c.z <= bz) continue;
    const t = (az - c.z) / drop;
    const x = ax + dx * t - c.x;
    const y = ay + dy * t - c.y;
    if (x * x + y * y < c.r * c.r) return false;
  }
  if (smokes.length === 0 || bz >= SMOKE_TOP) return true;
  // Smoke: the line's stretch below the cloud's top, as long as it truly is (it comes down steeply through it).
  const t = drop > 1e-6 ? Math.max(0, (az - SMOKE_TOP) / drop) : 0;
  return !smokeHides(smokes, ax + dx * t, ay + dy * t, Math.min(az, SMOKE_TOP), bx, by, bz);
}

const extent: SmokeExtent = { radius: 0, density: 0 };

/**
 * Dense smoke on the stretch from (ax, ay, az) down to (bx, by, bz), all of it under the clouds' top, is deeper than
 * sight sees through (SMOKE_SEE_DEPTH): the share of it over dense smoke along the floor (carved holes and where a
 * cloud does not reach left out) times its length in the air.
 */
function smokeHides(smokes: readonly SmokeCloud[], ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const flat = smath.hypot(bx - ax, by - ay);
  const long = smath.hypot(flat, az - bz);
  for (const c of smokes) {
    smokeExtent(c, extent);
    if (extent.density < SMOKE_BLOCKS_SIGHT) continue;
    const share = flat > 1e-6 ? (c.carves.length > 0 || c.flood ? denseLength(c, ax, ay, bx, by) : smokeChord(c, ax, ay, bx, by, extent.radius)) / flat : smath.hypot(bx - c.x, by - c.y) < extent.radius ? 1 : 0;
    if (share * long > SMOKE_SEE_DEPTH) return true;
  }
  return false;
}

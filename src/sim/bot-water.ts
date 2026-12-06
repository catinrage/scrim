/**
 * Bots and water (sim/water.ts): water tiles add pathing cost so bridges and fords are preferred,
 * shortcuts across deep water from dry land are avoided, and swimming bots do not try to shoot.
 */
import type { GameMap } from "./game-map";
import type { WalkGrid } from "./pathfinding";
import { WATER } from "./map-types";
import { floorWater, waterAt, waterCost } from "./water";

const hasWaterCache = new WeakMap<GameMap, { version: number; has: boolean }>();

/** Does `map` contain any water tiles at all? Cached per map version so dry maps pay zero cost. */
export function mapHasWater(map: GameMap): boolean {
  const cached = hasWaterCache.get(map);
  if (cached && cached.version === map.version) return cached.has;
  const floor = map.tiles.floor;
  let has = false;
  for (let i = 0; i < floor.length; i++) {
    if (floorWater(floor[i]!) !== WATER.None) {
      has = true;
      break;
    }
  }
  hasWaterCache.set(map, { version: map.version, has });
  return has;
}

/** Wrap `grid` with water traversal cost when the map has water (identity on dry maps). */
export function waterGrid(map: GameMap, grid: WalkGrid): WalkGrid {
  if (!mapHasWater(map)) return grid;
  const base = grid.cost;
  return {
    w: grid.w,
    h: grid.h,
    isWalkable: grid.isWalkable,
    cost: base ? (tx, ty) => base(tx, ty) + waterCost(map, tx, ty) : (tx, ty) => waterCost(map, tx, ty),
  };
}

/** True when a straight shortcut from (ax, ay) to (bx, by) enters deep water from dry/shallow ground. */
export function crossesDeepWater(map: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  if (!mapHasWater(map)) return false;
  if (waterAt(map, ax, ay) === WATER.Deep) return false;
  const dx = bx - ax;
  const dy = by - ay;
  const steps = Math.max(2, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (waterAt(map, ax + dx * t, ay + dy * t) === WATER.Deep) return true;
  }
  return false;
}

/**
 * Water and swimming (M16, docs/plan/milestones/battle-royale.md §5):
 * - **Shallow** (`FLOOR.shallow`, wading): 70 % land speed, shooting/using allowed, loud splashing steps.
 * - **Deep** (`FLOOR.deep`, swimming): 2.5 m/s whatever is held/stance/load, hands swimming (no shooting,
 *   throwing, using, pickup or drop; held item stashed and restored with its draw on exit), head-only
 *   silhouette (eye 0.25 m, chest 0.18 m, top 0.3 m) for the 2.5D line rule, loud strokes.
 * - **Vehicles**: slowed in shallow water; stall and sink (`vehicleSunk`) with crew ejected in deep water.
 * - **Items**: dropped in deep water sink (`sink`) and are lost.
 * - **Bots**: pay water pathing cost and do not fight while swimming.
 */
import { FLOOR, FLOOR_WATER, SOLID, WATER, type FloorName, type WaterDepth } from "./map-types";

/** The river's numbers (data). */
export const WATER_RULES = {
  /** Wading: the share of its speed a soldier keeps in shallow water. */
  wade: 0.7,
  /** Swimming (m/s), whatever is held, stance or load. */
  swim: 2.5,
  /** Swimming with Walk held: this share of `swim` (still loud: a stroke is a stroke). */
  swimWalk: 0.6,
  /** A swimmer's eye over the floor (m): its head just out of the water. */
  swimEye: 0.25,
  /** Where a round meets a swimmer (m): its shoulders at the surface. */
  swimChest: 0.18,
  /** A swimmer's top (m): what a line must pass under to meet it. */
  swimTop: 0.3,
  /** Steps in water are heard this many times as far as on land (splashing, stroking). */
  stepFar: 1.4,
  /** Metres a swimmer covers a stroke (its "step": one arm coming over). */
  stroke: 1.15,
  /** A vehicle in shallow water: the share of its top speed and its grip it keeps. */
  vehicleWade: 0.55,
  /** Bots: the extra cost of a tile of shallow water and of deep water on a path (tiles; sim/pathfinding.ts). */
  navShallow: 0.5,
  navDeep: 2,
} as const;

const DEPTH_OF_FLOOR: readonly WaterDepth[] = (() => {
  const out: WaterDepth[] = [];
  for (const [name, id] of Object.entries(FLOOR)) out[id] = FLOOR_WATER[name as FloorName] ?? WATER.None;
  return out;
})();

/** How deep the water of floor material `floor` is (FLOOR's index). */
export const floorWater = (floor: number): WaterDepth => DEPTH_OF_FLOOR[floor] ?? WATER.None;

/** The tiles a water query reads (GameMap satisfies it). */
export interface WaterTiles {
  floorAt(tx: number, ty: number): number;
  solidAt(tx: number, ty: number): number;
}

/** How deep the water on tile (tx, ty) is: none on a solid (its floor is its roof) or off the map. */
export function waterAtTile(map: WaterTiles, tx: number, ty: number): WaterDepth {
  if (map.solidAt(tx, ty) !== SOLID.Floor) return WATER.None;
  const f = map.floorAt(tx, ty);
  return f < 0 ? WATER.None : floorWater(f);
}

/** How deep the water at world point (x, y) is. */
export const waterAt = (map: WaterTiles, x: number, y: number): WaterDepth => waterAtTile(map, Math.floor(x), Math.floor(y));

/** Is (x, y) deep water? */
export const isDeep = (map: WaterTiles, x: number, y: number): boolean => waterAt(map, x, y) === WATER.Deep;

/** The water a body standing at (x, y) is in: none when its feet are up off the floor (`lift`: a deck, a hull's ring, gliding). */
export const waterUnder = (map: WaterTiles, s: { readonly x: number; readonly y: number; readonly lift?: number }): WaterDepth =>
  (s.lift ?? 0) > 0 ? WATER.None : waterAt(map, s.x, s.y);

/** Is it swimming (as its state says: `Soldier.water`, set as it moves)? */
export const swimming = (s: { readonly water?: number }): boolean => s.water === WATER.Deep;

/** Is it in water at all, wading or swimming? */
export const inWater = (s: { readonly water?: number }): boolean => (s.water ?? 0) > WATER.None;

/**
 * A soldier's top speed in the water it is in (`depth`), from its speed on land (`top`, its stance's and load's) —
 * before a status scales it: swimming its own speed whatever else, wading a share of the land's.
 */
export function waterSpeed(depth: WaterDepth, top: number, walking: boolean): number {
  if (depth === WATER.Deep) return WATER_RULES.swim * (walking ? WATER_RULES.swimWalk : 1);
  if (depth === WATER.Shallow) return top * WATER_RULES.wade;
  return top;
}

/** The extra cost of tile (tx, ty) on a bot's path (sim/pathfinding.ts WalkGrid.cost): water slows. */
export function waterCost(map: WaterTiles, tx: number, ty: number): number {
  const d = waterAtTile(map, tx, ty);
  return d === WATER.Deep ? WATER_RULES.navDeep : d === WATER.Shallow ? WATER_RULES.navShallow : 0;
}

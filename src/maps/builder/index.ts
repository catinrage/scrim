/**
 * The map builder (see map-builder.ts): layers + placements authored by code,
 * written as the MapDef the parser reads.
 */
export { MapBuilder, rect, type FloorOpts, type Rect, type SolidOpts } from "./map-builder";
export { encodeMap, tileSpec } from "./encode";
export { building, clearLanes, colonnade, helipad, mortarPit, opening, parkingBay, partition, road, sandbagNest, wallRing, type BuildingOpts, type Door, type Gate, type RoadOpts } from "./structures";
export { clearAround, connectPockets, fbm2, fillCracks, nearRoad, noise2, outcrop, patch, ridges, scatter, sealBorder, type OutcropOpts, type RidgeDepths } from "./nature";
export { cityBlock, courtyards, type BlockOpts, type BlockResult } from "./blocks";

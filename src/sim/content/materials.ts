/**
 * Breakable walls, as data (docs/design/foundation.md §3.4 "Breakable
 * tiles"): what a tile of each wall material takes before it breaks and what
 * it leaves. One per wall material (sim/map-types.ts WALL), by its name.
 * Every one has hp 0 today: nothing breaks yet — the state shape and the
 * path (sim/damage/tiles.ts `damageTile`) are here for when something does.
 * APPEND-ONLY, in WALL's order.
 */
import type { TileMaterial } from "../damage/types";
import { TILE_FLAG } from "../map-types";

/** Broken, a wall leaves open ground strewn with rubble. */
const RUBBLE = { solid: "floor", flags: TILE_FLAG.Rubble } as const;

export const MATERIAL_DEFS: readonly TileMaterial[] = [
  { id: "sandstone", hp: 0, breaksInto: RUBBLE },
  { id: "crate", hp: 0, breaksInto: RUBBLE },
  { id: "sandbag", hp: 0, breaksInto: RUBBLE },
  { id: "plaster", hp: 0, breaksInto: RUBBLE },
  { id: "metal", hp: 0, breaksInto: RUBBLE },
  { id: "rock", hp: 0, breaksInto: RUBBLE },
  { id: "concrete", hp: 0, breaksInto: RUBBLE },
];

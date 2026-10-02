/**
 * Breakable walls, as data (docs/design/foundation.md §3.4 "Breakable
 * tiles"): what a tile of each wall material takes before it breaks and what
 * it leaves. One per wall material (sim/map-types.ts WALL), by its name.
 * Every one has hp 0 today: nothing breaks yet — the state shape and the
 * path (sim/damage/tiles.ts `damageTile`) are here for when something does.
 * `sound`: the share of a sound's reach a metre of it leaves, wall-high,
 * between the sound and an ear (sim/perception/hearing.ts): a wooden door
 * muffles, masonry muffles more, rock most.
 * APPEND-ONLY, in WALL's order.
 */
import type { TileMaterial } from "../damage/types";
import { TILE_FLAG } from "../map-types";

/** Broken, a wall leaves open ground strewn with rubble. */
const RUBBLE = { solid: "floor", flags: TILE_FLAG.Rubble } as const;

export const MATERIAL_DEFS: readonly TileMaterial[] = [
  { id: "sandstone", hp: 0, breaksInto: RUBBLE, sound: 0.5 },
  // Wood: a stack of crates, and a wooden door's leaf (content/doors.ts).
  { id: "crate", hp: 0, breaksInto: RUBBLE, sound: 0.7 },
  { id: "sandbag", hp: 0, breaksInto: RUBBLE, sound: 0.55 },
  { id: "plaster", hp: 0, breaksInto: RUBBLE, sound: 0.5 },
  // Sheet steel: a gate's leaves, a steel door.
  { id: "metal", hp: 0, breaksInto: RUBBLE, sound: 0.6 },
  { id: "rock", hp: 0, breaksInto: RUBBLE, sound: 0.35 },
  { id: "concrete", hp: 0, breaksInto: RUBBLE, sound: 0.45 },
  // A thicket of thorn: what is cut down leaves bare ground.
  { id: "hedge", hp: 0, breaksInto: { solid: "floor", flags: 0 }, sound: 0.3 },
];

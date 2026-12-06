/**
 * The Depot (docs/plan M14): Heist's first level — a walled depot at night,
 * 128 × 48 m, twice Dust Yard (it grew east: east-plan.ts). A warehouse and an office block inside a
 * concrete perimeter, a guard hut by the gate, a yard of gravel and asphalt
 * between them lit in three pools; the safe in the office's far room behind
 * a locked steel door; the way out in a lot behind the north-east corner.
 * The plan and the three ways to the safe are layout.ts; the ground and the
 * cover yard.ts, the buildings buildings.ts, the doors, lamps, switches, the
 * safe and the way out fixtures.ts, the guards' posts and routes routes.ts.
 *
 * It is the map `?mode=heist` opens (sim/teams/mode-heist.ts names it).
 * Authored as data with the map builder (src/maps/builder): built the same
 * every time.
 */
import type { MapDef } from "../../sim/map-types";
import { HEIST_MODE } from "../../sim/heist/types";
import { encodeMap, MapBuilder } from "../builder";
import { NIGHT_MODES } from "../modes";
import { doorways, hut, office, warehouse } from "./buildings";
import { bank, booth, eastCover, eastLamps, eastObjectives, eastSurfaces, eastSwitches, garage } from "./east";
import { doors, lamps, objectives, security, switches } from "./fixtures";
import { DEPOT_SIZE } from "./layout";
import { guards } from "./routes";
import { cover, perimeter, plants, surfaces, surroundings } from "./yard";

export { BLOCKS, CHAIN_LINK, CIRCUITS, DEPOT_SIZE, DEPOT_SPOTS, DOORS, doorSpot, EAST_GATE, FENCE, GATE, LOOT_SPOTS, ROOMS, SAFE_SPOTS } from "./layout";
export type { Circuit, DoorName, DoorPlan } from "./layout";
export { POSTS, ROUTES } from "./routes";

/** How far the radar reaches on the Depot (m): the yard from the gate to the office's front. */
export const DEPOT_RADAR_RANGE = 24;

/** Where the thieves start (tiles), the first the lone thief's: the street's far side, west of the gate. */
const THIEVES = [[18, 44], [20, 44], [17, 45], [19, 45]] as const;
/** Where guards beyond the five posts would start (tiles): the lobby. */
const SPARE_GUARDS = [[36, 12], [38, 12]] as const;

export function buildDepot(): MapDef {
  const b = new MapBuilder(DEPOT_SIZE.w, DEPOT_SIZE.h, DEPOT_SIZE.seed, "earth");
  surroundings(b);
  perimeter(b);
  surfaces(b);
  eastSurfaces(b);
  warehouse(b);
  office(b);
  hut(b);
  garage(b);
  bank(b);
  booth(b);
  doorways(b);
  cover(b);
  eastCover(b);
  plants(b);
  doors(b);
  lamps(b);
  eastLamps(b);
  switches(b);
  eastSwitches(b);
  objectives(b);
  eastObjectives(b);
  security(b);
  guards(b);
  for (const [x, y] of THIEVES) b.spawn(0, x, y, 0);
  for (const [x, y] of SPARE_GUARDS) b.spawn(1, x, y, Math.PI / 2);
  // Heist's level, and the night's: the menu offers it for a heist and for Nightfall (MapDef.modes).
  return encodeMap(b, { id: "depot", name: "Depot", radarRange: DEPOT_RADAR_RANGE, modes: [HEIST_MODE, ...NIGHT_MODES] });
}

export const DEPOT: MapDef = buildDepot();

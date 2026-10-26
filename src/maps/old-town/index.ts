/**
 * Old Town: the base-war map (the strategy mode's first ground; its design is the owner's doc of 2026-10-26). Two
 * walled bases at the ends of a town, 208 × 120 m, three lanes between them — the Top lane, the Mid avenue, the
 * Bottom lane —, alleys linking the lanes, nine forward pads in squares of their own, the central plaza with its
 * island. Mirrored across the middle, so both sides play the same ground (layout.ts).
 *
 * The plan is layout.ts; the houses town.ts, the bases bases.ts, the lanes, squares, alleys and stalls streets.ts,
 * the lamps lights.ts, what it marks out for the mode — HQs, build grids, pads, lane routes, place names —
 * places.ts. Authored as data with the map builder (src/maps/builder): built the same every time.
 */
import type { MapDef } from "../../sim/map-types";
import { encodeMap, MapBuilder } from "../builder";
import { BASEWAR_MODES, FIGHT_MODES } from "../modes";
import { bases, grids } from "./bases";
import { OLD_TOWN_SIZE } from "./layout";
import { lamps } from "./lights";
import { places } from "./places";
import { streets } from "./streets";
import { roofs, town } from "./town";

export { BASES, CENTRAL_PLAZA, HQS, LANES, LANE_NAMES, OLD_TOWN_SIZE, PADS, PAD_SIZE, SIDES, type Lane, type LaneIndex, type Pad } from "./layout";
export { CALLOUTS } from "./places";

/** How far the radar reaches on Old Town (m): a lane's stretch either side. */
export const OLD_TOWN_RADAR_RANGE = 40;

/** The games Old Town is offered for: the fights, and base war, whose town it is. */
const SUITS: readonly string[] = [...FIGHT_MODES, ...BASEWAR_MODES];

export function buildOldTown(): MapDef {
  const b = new MapBuilder(OLD_TOWN_SIZE.w, OLD_TOWN_SIZE.h, OLD_TOWN_SIZE.seed, "sand");
  const lots = town(b);
  bases(b);
  streets(b);
  grids(b);
  lamps(b);
  roofs(b, lots);
  b.pruneRoofProps();
  places(b);
  return encodeMap(b, { id: "old-town", name: "Old Town", radarRange: OLD_TOWN_RADAR_RANGE, modes: SUITS });
}

export const OLD_TOWN: MapDef = buildOldTown();

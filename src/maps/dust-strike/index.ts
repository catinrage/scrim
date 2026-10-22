/**
 * Dust Strike (docs/plan M6, piece C): Strike's first map — a two-site
 * desert town for bomb defusal, five against five, 90 × 80 m, in Dust Yard's
 * materials. The attackers start in the south, the defenders in the north
 * between the sites; Site A is the terrace in the east (reached by Long, the
 * flank along the east edge, and by the short way up from the middle), Site
 * B the walled court in the west (reached by the tunnels, and from the
 * defenders' side by its doors and its window); the middle is a straight
 * lane with a line of sight through its doors.
 *
 * The plan is layout.ts; the houses town.ts, the lanes cut through them
 * lanes.ts, the sites sites.ts, the middle and the tunnels middle.ts, Long
 * and the yards outside it flanks.ts, the two ends and the defenders'
 * streets yards.ts, the lamps lights.ts, what it marks out for Strike — the
 * buy zones, the sites, the places by name — places.ts; Capture the Flag's two bases flags.ts. Authored as data
 * with the map builder (src/maps/builder): built the same every time.
 */
import type { MapDef } from "../../sim/map-types";
import { encodeMap, MapBuilder } from "../builder";
import { BEACON_MODES, CTF_MODES, STRIKE_MODES } from "../modes";
import { beacons } from "./beacons";
import { long, outsideLong, outsideTunnels, sideAlley } from "./flanks";
import { lanes } from "./lanes";
import { STRIKE_SIZE } from "./layout";
import { lamps } from "./lights";
import { middle, tunnels } from "./middle";
import { flags } from "./flags";
import { places } from "./places";
import { siteA, siteB } from "./sites";
import { roofs, town } from "./town";
import { attackersYard, defendersYard, streets } from "./yards";

export { AREAS, BUY_ZONES, ENTRANCES, GATES, PARAPET, PIT, RAMP, SIDE, SITES, SPAWNS, STRIKE_SIZE, STRIKE_SPOTS, WINDOW_SILLS } from "./layout";
export type { AreaName, Gate, Ground, SiteName } from "./layout";
export { CALLOUTS, type Callout } from "./places";

/** How far the radar reaches on Dust Strike (m): a site and the lanes into it. */
export const STRIKE_RADAR_RANGE = 28;

/**
 * The games Dust Strike is offered for (MapDef.modes): Strike and its practice — it marks out all they ask of a map
 * (places.ts) — and the deathmatches: a two-site town is a ground for them too. Not the sandbox, which has its yards:
 * an address still opens it in any mode (`?map=dust-strike`).
 */
const SUITS: readonly string[] = [...STRIKE_MODES, "tdm", "dm", "elimination", ...BEACON_MODES, ...CTF_MODES];

export function buildDustStrike(): MapDef {
  const b = new MapBuilder(STRIKE_SIZE.w, STRIKE_SIZE.h, STRIKE_SIZE.seed, "sand");
  const lots = town(b);
  lanes(b);
  siteA(b);
  siteB(b);
  middle(b);
  tunnels(b);
  long(b);
  outsideLong(b);
  outsideTunnels(b);
  sideAlley(b);
  attackersYard(b);
  defendersYard(b);
  streets(b);
  lamps(b);
  roofs(b, lots);
  places(b);
  beacons(b);
  // Capture the Flag's two bases (flags.ts): a base in each side's yard.
  flags(b);
  return encodeMap(b, { id: "dust-strike", name: "Dust Strike", radarRange: STRIKE_RADAR_RANGE, modes: SUITS });
}

export const DUST_STRIKE: MapDef = buildDustStrike();

/**
 * Dust Valley (docs/ROADMAP.md Phase 2): the big sandbox map, built for the
 * vehicles to come. 192 × 128 m — eight times Dust Yard — a desert valley
 * between rocky ridges: the task force's forward operating base in the west
 * (team 1: a motor pool, a helipad, sandbag MG nests, mortar pits), the
 * raiders' walled town in the east (team 0: a market arcade, a plaza,
 * alleys, courtyards and a tunnel), and between them a checkpoint and a
 * crossroads on the highway, a village on the north road, a walled villa
 * compound, old ruins, an oasis and open desert with rock outcrops and a
 * wadi — and quads to cross it on. Authored as data with the map builder (src/maps/builder); the plan
 * is layout.ts, each district its own file.
 */
import { encodeMap, MapBuilder, sealBorder } from "../builder";
import { BEACON_MODES, CTF_MODES, FIGHT_MODES, NIGHT_MODES } from "../modes";
import { beacons } from "./beacons";
import type { MapDef } from "../../sim/map-types";
import { base } from "./base";
import { checkpoint, crossroads } from "./checkpoint";
import { compound } from "./compound";
import { desert } from "./desert";
import { flags } from "./flags";
import { SPOTS, VALLEY } from "./layout";
import { roads } from "./roads";
import { terrain } from "./terrain";
import { town } from "./town";
import { village } from "./village";
import { quads } from "./quads";

export { DISTRICTS, NODES, SPOTS, VALLEY } from "./layout";

/** How far the radar reaches on Dust Valley (m): a wider view for a wider map. */
export const VALLEY_RADAR_RANGE = 40;

export function buildDustValley(): MapDef {
  const b = new MapBuilder(VALLEY.w, VALLEY.h, VALLEY.seed, "sand");
  terrain(b);
  roads(b);
  base(b);
  checkpoint(b);
  crossroads(b);
  village(b);
  compound(b);
  town(b);
  desert(b);
  // Where the ridges meet what was built at their foot: rock over the corners no one could use.
  sealBorder(b, 7, Math.floor(SPOTS.plaza.x), Math.floor(SPOTS.plaza.y), "rock");
  b.pruneRoofProps();
  beacons(b);
  // Capture the Flag's two bases (flags.ts).
  flags(b);
  // The quads (quads.ts): last, so every placement before them keeps its place.
  quads(b);
  return encodeMap(b, { id: "dust-valley", name: "Dust Valley", radarRange: VALLEY_RADAR_RANGE, modes: [...FIGHT_MODES, ...BEACON_MODES, ...NIGHT_MODES, ...CTF_MODES] });
}

export const DUST_VALLEY: MapDef = buildDustValley();

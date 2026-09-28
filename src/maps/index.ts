/**
 * Map registry. APPEND-ONLY: add a line per map. DEFAULT_MAP_ID names the map
 * the game loads (Dust Yard since M1; the M0 test yard stays for tests).
 */
import type { MapDef } from "../sim/map-types";
import { DUST_VALLEY } from "./dust-valley";
import { DUST_YARD } from "./dust-yard";
import { TEST_YARD } from "./test-yard";

export const MAPS: readonly MapDef[] = [TEST_YARD, DUST_YARD, DUST_VALLEY];

export const DEFAULT_MAP_ID = DUST_YARD.id;

export function mapById(id: string): MapDef {
  const def = MAPS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown map "${id}". Known: ${MAPS.map((m) => m.id).join(", ")}`);
  return def;
}

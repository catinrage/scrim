/**
 * Map registry. APPEND-ONLY: add a line per map. DEFAULT_MAP_ID names the map
 * the game loads: Dust Valley, the big map (Phase 2). Dust Yard (M1–M6) stays
 * for the tests and shot scenarios written on it (`?map=dust-yard`), the M0
 * test yard for the tests that use it. The heist's test map (`test-heist`: a
 * walled depot at night) is what `?mode=heist` opens.
 */
import type { MapDef } from "../sim/map-types";
import { DUST_VALLEY } from "./dust-valley";
import { DUST_YARD } from "./dust-yard";
import { HEIST_TEST } from "./heist-test";
import { TEST_YARD } from "./test-yard";

export const MAPS: readonly MapDef[] = [TEST_YARD, DUST_YARD, DUST_VALLEY, HEIST_TEST];

export const DEFAULT_MAP_ID = DUST_VALLEY.id;

export function mapById(id: string): MapDef {
  const def = MAPS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown map "${id}". Known: ${MAPS.map((m) => m.id).join(", ")}`);
  return def;
}

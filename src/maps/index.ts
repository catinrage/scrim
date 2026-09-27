/**
 * Map registry. APPEND-ONLY: add a line per map. The first entry is the default.
 */
import type { MapDef } from "../sim/map-types";
import { TEST_YARD } from "./test-yard";

export const MAPS: readonly MapDef[] = [TEST_YARD];

export const DEFAULT_MAP_ID = TEST_YARD.id;

export function mapById(id: string): MapDef {
  const def = MAPS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown map "${id}". Known: ${MAPS.map((m) => m.id).join(", ")}`);
  return def;
}

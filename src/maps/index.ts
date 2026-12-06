/**
 * Map registry. APPEND-ONLY: add a line per map. DEFAULT_MAP_ID names the map
 * the game loads: Dust Valley, the big map (Phase 2). Dust Yard (M1–M6) stays
 * for the tests and shot scenarios written on it (`?map=dust-yard`), the M0
 * test yard for the tests that use it, the test annex for the doors, the
 * lamps and their switches (`?map=test-annex`). The Depot (`depot`: a walled
 * depot at night) is Heist's level, the map `?mode=heist` opens; the heist's
 * test map (`test-heist`) stays for the tests written on it. Dust Strike
 * (`dust-strike`: a two-site desert town) is Strike's first map. A map may
 * name the modes it suits (`MapDef.modes`, ./modes.ts): the hosts offer it
 * for those only. Old Town (`old-town`: a town between two walled bases, three
 * lanes) is the base-war map.
 */
import type { MapDef } from "../sim/map-types";
import { modeById } from "../sim/teams/modes";
import { DUST_VALLEY } from "./dust-valley";
import { DEPOT } from "./depot";
import { DUST_STRIKE } from "./dust-strike";
import { DUST_YARD } from "./dust-yard";
import { HEIST_TEST } from "./heist-test";
import { TEST_ANNEX } from "./test-annex";
import { TEST_YARD } from "./test-yard";
import { QUARANTINE } from "./quarantine";
import { DOGHOUSE } from "./doghouse";
import { WILDCARD } from "./wildcard";
import { MERIDIAN_MAP } from "./meridian";
import { OLD_TOWN } from "./old-town";
import { HARBOR } from "./harbor";
import { FROSTPEAK } from "./frostpeak";
import { HARBOR_STRIKE } from "./harbor-strike";
import { RIVERBEND } from "./riverbend";

export const MAPS: readonly MapDef[] = [TEST_YARD, DUST_YARD, DUST_VALLEY, TEST_ANNEX, HEIST_TEST, DEPOT, DUST_STRIKE, DOGHOUSE, QUARANTINE, WILDCARD, MERIDIAN_MAP, OLD_TOWN, HARBOR, FROSTPEAK, HARBOR_STRIKE, RIVERBEND];

export const DEFAULT_MAP_ID = DUST_VALLEY.id;

export function mapById(id: string): MapDef {
  const def = MAPS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown map "${id}". Known: ${MAPS.map((m) => m.id).join(", ")}`);
  return def;
}

export { BASEWAR_MODES, BEACON_MODES, BR_MODES, CTF_MODES, FIGHT_MODES, mapSuits, NIGHT_MODES, STRIKE_MODES, TUTORIAL_MODES } from "./modes";

/**
 * The map a match of game mode `mode` opens on when its host names none: the mode's own (`GameModeDef.map`), else the
 * default map. What a headless server hands the match recipe (sim/recipe.ts `createMatch`), which imports no maps.
 */
export const mapForMode = (mode: string): MapDef => mapById(modeById(mode).map ?? DEFAULT_MAP_ID);

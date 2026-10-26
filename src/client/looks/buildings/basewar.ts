/**
 * Base war's buildings' looks (the definitions: sim/content/buildings/basewar.ts; the models: basewar-models.ts): how
 * the HQ and each spawner is drawn at every stage of its life, and their icons — side views in the kill feed's
 * 64 × 20 frame (the build menu's and the commander's).
 */
import { BASEWAR } from "../../../sim/content/buildings/basewar";
import type { IconDef } from "../types";
import {
  AIRFIELD_MODEL,
  BARRACKS_ASSAULT_MODEL,
  BARRACKS_MARKSMEN_MODEL,
  BARRACKS_MODEL,
  BAY_SIZE,
  BAY_GHOST,
  BAY_WRECK,
  FIELD_HOSPITAL_MODEL,
  HQ_MODEL,
  HQ_WRECK,
  MOTOR_POOL_MODEL,
  ROCKET_RANGE_MODEL,
  SNIPER_LODGE_MODEL,
  SPAWNER_SIZE,
  SPAWNER_GHOST,
  SPAWNER_WRECK,
} from "./basewar-models";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import type { BuildingLook, ShadowCapsule } from "./types";

/** A hut side on: its walls, its roof's overhang, its door (cut out). The ground at y 19.4. */
const HUT = "M14 7H50V19.4H14ZM12 5.4H52V7.4H12ZM43 11H48V19.4H43Z";

const ICONS: readonly IconDef[] = [
  // The HQ: the bunker, the command room on it, the mast, the dish.
  { id: "basewar-hq", path: "M8 9.4H52V19.4H8ZM18 5H40V9.4H18ZM12 0.6H13.6V9.4H12ZM44 3.4A4 4 0 0 1 50 7.6L44 7.6Z" },
  // The Barracks: the hut and a flag beside it.
  { id: "barracks", path: `${HUT}M55 2H56.4V19.4H55ZM56.4 2H62V5.6H56.4Z` },
  // The Rocket Range: the hut and its rack of tubes pitched up.
  { id: "rocket-range", path: `${HUT}M18 4.6L36 0.6L36.6 3L18.6 7ZM20 7.2L38 3.2L38.6 5.6L20.6 9.6Z` },
  // The Sniper Lodge: the hut and its lookout.
  { id: "sniper-lodge", path: `${HUT}M22 0.4H40V1.6H22ZM23 1.6H24.4V5.4H23ZM37.6 1.6H39V5.4H37.6Z` },
  // The Field Hospital: the hut and a cross on it.
  { id: "field-hospital", path: `${HUT}M26 9H30V11.6H32.6V15.6H30V18.2H26V15.6H23.4V11.6H26Z` },
  // The Motor Pool: a wide bay and its door.
  { id: "motor-pool", path: "M6 6H58V19.4H6ZM4 4.4H60V6.4H4ZM22 9.4H48V19.4H22Z" },
  // The Airfield: the bay, a mast and its windsock.
  { id: "airfield", path: "M10 8H54V19.4H10ZM8 6.4H56V8.4H8ZM12 0.6H13.4V6.4H12ZM13.4 0.6L22 2L22 3.6L13.4 4.4Z" },
  // The Barracks' branches: its hut with a second storey, or a lookout.
  { id: "barracks-assault", path: `${HUT}M18 1.4H32V5.4H18ZM55 2H56.4V19.4H55ZM56.4 2H62V5.6H56.4Z` },
  { id: "barracks-marksmen", path: `${HUT}M18 0.4H34V1.6H18ZM19 1.6H20.4V5.4H19ZM31.6 1.6H33V5.4H31.6ZM55 2H56.4V19.4H55Z` },
];

const SITES = BASEWAR.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const P = (x: number, y: number, z: number) => ({ x, y, z });

/** A box's sun shadow: two capsules along it, half its height up. */
function boxShadow(l: number, w: number, h: number): ShadowCapsule[] {
  const r = Math.min(w, h) / 2;
  return [
    { a: P(-l / 2 + r * 0.6, -w / 4, h / 2), b: P(l / 2 - r * 0.6, -w / 4, h / 2), r },
    { a: P(-l / 2 + r * 0.6, w / 4, h / 2), b: P(l / 2 - r * 0.6, w / 4, h / 2), r },
  ];
}

const spawner = (id: string, model: string, bay = false): BuildingLook => ({
  id,
  icon: id,
  model,
  site: `${id}-site`,
  wreck: bay ? BAY_WRECK.id : SPAWNER_WRECK.id,
  ghost: bay ? BAY_GHOST.id : SPAWNER_GHOST.id,
  shadow: bay ? boxShadow(BAY_SIZE.l, BAY_SIZE.w, BAY_SIZE.h) : boxShadow(SPAWNER_SIZE.l, SPAWNER_SIZE.w, SPAWNER_SIZE.h),
  contact: 0.8,
  surface: "concrete",
  char: 0.8,
  flames: 1.3,
});

const BUILDING_LOOKS: readonly BuildingLook[] = [
  {
    id: "basewar-hq",
    icon: "basewar-hq",
    model: HQ_MODEL.id,
    site: "basewar-hq-site",
    wreck: HQ_WRECK.id,
    shadow: [...boxShadow(5.8, 5.8, 3.2), { a: P(-0.3, 0, 3.7), b: P(-0.3, 0, 3.8), r: 1.5 }, { a: P(-2.3, -2.3, 3.2), b: P(-2.3, -2.3, 7.3), r: 0.07 }],
    contact: 0.9,
    surface: "concrete",
    char: 0.85,
    flames: 2.4,
  },
  spawner("barracks", BARRACKS_MODEL.id),
  spawner("rocket-range", ROCKET_RANGE_MODEL.id),
  spawner("sniper-lodge", SNIPER_LODGE_MODEL.id),
  spawner("field-hospital", FIELD_HOSPITAL_MODEL.id),
  spawner("motor-pool", MOTOR_POOL_MODEL.id, true),
  spawner("airfield", AIRFIELD_MODEL.id, true),
  spawner("barracks-assault", BARRACKS_ASSAULT_MODEL.id),
  spawner("barracks-marksmen", BARRACKS_MARKSMEN_MODEL.id),
];

/** Base war's batch: the HQ and the spawners. */
export const BASEWAR_LOOKS: BuildingLooksBatch = {
  id: "basewar",
  icons: ICONS,
  models: [HQ_MODEL, HQ_WRECK, BARRACKS_MODEL, ROCKET_RANGE_MODEL, SNIPER_LODGE_MODEL, FIELD_HOSPITAL_MODEL, MOTOR_POOL_MODEL, AIRFIELD_MODEL, BARRACKS_ASSAULT_MODEL, BARRACKS_MARKSMEN_MODEL, SPAWNER_WRECK, BAY_WRECK, SPAWNER_GHOST, BAY_GHOST, ...SITES],
  buildings: BUILDING_LOOKS,
};

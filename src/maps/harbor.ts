/**
 * Night Harbor: a 72 x 52 rain-slicked industrial port and warehouse yard.
 *
 * Team A spawns on the west concrete dock under a covered quay shelter; Team B
 * spawns in the east depot loading bay. Three tactical lanes link them:
 *  - north: timber-plank waterfront pier with a covered pier office (wooden
 *    doors, switchable hanging lanterns), sandbag fighting positions, and
 *    pier floodlights sweeping the wet quay;
 *  - middle: asphalt container yard with staggered corrugated-metal shipping
 *    containers, painted bay markings, low crate/sandbag cover, and diagonal
 *    floodlights throwing sharp container shadows;
 *  - south: a tall covered freight warehouse with wide loading bays, interior
 *    CQB partitions, switchable bay lanterns, unlocked steel doors opening
 *    onto a wet back-alley flank, and a main harbor fuse box outside its north
 *    wall.
 *
 * Suited for open fights, Capture the Flag, Beacon, and Nightfall.
 */
import { building, encodeMap, MapBuilder, partition, rect, type Rect } from "./builder";
import { BEACON_MODES, CTF_MODES, FIGHT_MODES, NIGHT_MODES } from "./modes";
import { TILE_FLAG, type MapDef } from "../sim/map-types";

export const HARBOR_SIZE = { w: 72, h: 52 } as const;

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;
const WALL_FACE = 0.02;

/** Named tactical areas (tile rectangles, x0/y0 inclusive, x1/y1 exclusive). */
export const HARBOR_AREAS = {
  westDock: rect(1, 12, 13, 28),
  eastDepot: rect(58, 12, 13, 28),
  northPier: rect(14, 1, 44, 13),
  pierOffice: rect(30, 1, 12, 7),
  containerYard: rect(14, 14, 44, 23),
  southWarehouse: rect(22, 37, 28, 10),
  southAlley: rect(14, 47, 44, 4),
} as const satisfies Readonly<Record<string, Rect>>;

const region = (b: MapBuilder, kind: "callout" | "buy-zone", r: Rect, params: Readonly<Record<string, string | number>>): void => {
  b.entity(kind, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0, { w: r.x1 - r.x0, h: r.y1 - r.y0, ...params });
};

/** Build Night Harbor deterministically via MapBuilder. */
export function buildHarbor(): MapDef {
  const b = new MapBuilder(HARBOR_SIZE.w, HARBOR_SIZE.h, 0x4a1b04, "asphalt");

  // Outer concrete seawall perimeter (closed border).
  b.ring(rect(0, 0, HARBOR_SIZE.w, HARBOR_SIZE.h), "tall", { wall: "concrete", roof: "concrete", trim: true });

  // ------------------------------------------------------- floor surfaces ---
  // North waterfront: timber-plank pier edging onto a concrete quay apron.
  b.ground(rect(1, 1, 70, 5), "planks", { cracks: true });
  b.ground(rect(1, 6, 70, 8), "concrete", { cracks: true });

  // West dock (Team A) and east loading depot (Team B) concrete aprons.
  b.ground(rect(1, 12, 13, 28), "concrete");
  b.ground(rect(1, 12, 2, 28), "metal");
  b.ground(rect(58, 12, 13, 28), "concrete");
  b.ground(rect(69, 12, 2, 28), "metal");

  // Painted loading bays and main asphalt haul road through the container yard.
  b.flag(rect(3, 19, 6, 14), TILE_FLAG.Bay);
  b.flag(rect(63, 19, 6, 14), TILE_FLAG.Bay);
  b.flag(rect(14, 24, 44, 2), TILE_FLAG.Lane);
  b.flag(rect(16, 14, 9, 5), TILE_FLAG.Bay);
  b.flag(rect(47, 14, 9, 5), TILE_FLAG.Bay);
  b.flag(rect(16, 32, 9, 5), TILE_FLAG.Bay);
  b.flag(rect(47, 32, 9, 5), TILE_FLAG.Bay);

  // South warehouse concrete apron and worn back alley.
  b.ground(rect(14, 37, 44, 10), "concrete", { cracks: true });
  b.ground(rect(1, 40, 13, 11), "asphalt", { cracks: true });
  b.ground(rect(58, 40, 13, 11), "asphalt", { cracks: true });
  b.ground(rect(14, 47, 44, 4), "asphalt", { cracks: true, rubble: true });

  // ------------------------------------------------ spawn yard structures ---
  // Covered canopies sheltering Team A (west) and Team B (east) spawn bays.
  b.cover(rect(1, 19, 7, 14));
  b.cover(rect(64, 19, 7, 14));
  // Canopy support pillars along the open courtyard edge.
  for (const py of [19, 25, 32]) {
    b.block(rect(7, py, 1, 1), "wall", { wall: "metal", roof: "metal", covered: true });
    b.block(rect(64, py, 1, 1), "wall", { wall: "metal", roof: "metal", covered: true });
  }
  // Protective baffle walls framing spawn yards without choking exits.
  b.block(rect(12, 12, 2, 5), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(12, 34, 2, 6), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(58, 12, 2, 5), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(58, 34, 2, 6), "wall", { wall: "concrete", roof: "concrete", trim: true });
  // Low sandbag and crate cover facing mid.
  b.block(rect(11, 22, 1, 3), "low", { wall: "sandbag" });
  b.block(rect(11, 28, 1, 2), "low", { wall: "crate" });
  b.block(rect(60, 22, 1, 2), "low", { wall: "crate" });
  b.block(rect(60, 27, 1, 3), "low", { wall: "sandbag" });

  // -------------------------------------------------- north waterfront pier ---
  // Hollow covered pier office flush against north seawall with wide south bay and two wooden side doors.
  building(b, rect(30, 1, 12, 7), {
    height: "wall",
    wall: "metal",
    roof: "metal",
    hollow: "planks",
    doors: [
      { x: 35, y: 7, w: 2 },
      { x: 30, y: 4, w: 1 },
      { x: 41, y: 4, w: 1 },
    ],
  });
  b.entity("door", 30.5, 4.5, WEST, { def: "wooden-door", locked: false });
  b.entity("door", 41.5, 4.5, EAST, { def: "wooden-door", locked: false });
  // Interior desk/crate cover flush against north wall inside pier office.
  b.block(rect(31, 2, 2, 1), "low", { wall: "crate" });
  b.block(rect(39, 2, 2, 1), "low", { wall: "crate" });

  // Pier cover: low crates and sandbags overlooking the waterfront.
  b.block(rect(19, 6, 3, 1), "low", { wall: "sandbag" });
  b.block(rect(50, 6, 3, 1), "low", { wall: "sandbag" });
  b.block(rect(16, 3, 2, 2), "low", { wall: "crate" });
  b.block(rect(54, 3, 2, 2), "low", { wall: "crate" });
  b.block(rect(26, 11, 2, 1), "low", { wall: "crate" });
  b.block(rect(44, 11, 2, 1), "low", { wall: "crate" });

  // ------------------------------------------ middle shipping container yard ---
  // Staggered corrugated-metal shipping containers (wall height, metal roof).
  const containers: readonly Rect[] = [
    rect(17, 15, 7, 3),
    rect(17, 32, 7, 3),
    rect(48, 15, 7, 3),
    rect(48, 32, 7, 3),
    rect(26, 20, 3, 6),
    rect(43, 25, 3, 6),
    rect(28, 29, 5, 3),
    rect(39, 19, 5, 3),
  ];
  for (const c of containers) {
    b.block(c, "wall", { wall: "metal", roof: "metal", trim: true });
  }
  // Low tactical cover (0.95 m crates and sandbags) around the container lanes.
  b.block(rect(22, 21, 2, 1), "low", { wall: "crate" });
  b.block(rect(48, 29, 2, 1), "low", { wall: "crate" });
  b.block(rect(33, 16, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(37, 34, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(31, 24, 1, 2), "low", { wall: "sandbag" });
  b.block(rect(40, 25, 1, 2), "low", { wall: "sandbag" });
  b.block(rect(16, 28, 2, 1), "low", { wall: "crate" });
  b.block(rect(54, 22, 2, 1), "low", { wall: "crate" });

  // --------------------------------------- south covered freight warehouse ---
  building(b, rect(22, 37, 28, 10), {
    height: "tall",
    wall: "concrete",
    roof: "concrete",
    trim: true,
    hollow: "concrete",
    doors: [
      { x: 27, y: 37, w: 3 },
      { x: 42, y: 37, w: 3 },
      { x: 22, y: 41, w: 2 },
      { x: 49, y: 41, w: 2 },
      { x: 29, y: 46, w: 1 },
      { x: 42, y: 46, w: 1 },
    ],
    vents: [
      [24, 37],
      [47, 37],
      [24, 46],
      [47, 46],
    ],
  });
  // Unlocked steel doors opening onto the south back alley.
  b.entity("door", 29.5, 46.5, SOUTH, { def: "steel-door", locked: false });
  b.entity("door", 42.5, 46.5, SOUTH, { def: "steel-door", locked: false });

  // Interior partition dividing West Freight Bay and East Freight Bay.
  partition(b, 35, 38, 35, 45, {
    height: "wall",
    wall: "metal",
    floor: "concrete",
    doors: [
      { x: 35, y: 40, w: 2 },
      { x: 35, y: 44, w: 1 },
    ],
  });
  b.entity("door", 35.5, 44.5, EAST, { def: "wooden-door", locked: false });

  // Interior freight crate stacks & metal shelving (low cover, wide aisles).
  b.block(rect(25, 44, 2, 2), "low", { wall: "crate" });
  b.block(rect(31, 40, 2, 2), "low", { wall: "metal" });
  b.block(rect(38, 42, 2, 2), "low", { wall: "metal" });
  b.block(rect(44, 40, 2, 2), "low", { wall: "crate" });

  // South-west and south-east service yard cover.
  b.block(rect(16, 42, 2, 2), "low", { wall: "crate" });
  b.block(rect(54, 42, 2, 2), "low", { wall: "crate" });
  b.block(rect(18, 48, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(52, 48, 2, 1), "low", { wall: "sandbag" });

  // ------------------------------------------------ lighting & switches ---
  // Covered spawn canopies (warm hanging lanterns on switchable circuits).
  b.prop("lantern", 4.5, 22.5, { circuit: "west-dock" });
  b.prop("lantern", 4.5, 29.5, { circuit: "west-dock" });
  b.entity("switch", 7.5, 24.4, NORTH, { circuit: "west-dock" });

  b.prop("lantern", 67.5, 22.5, { circuit: "east-depot" });
  b.prop("lantern", 67.5, 29.5, { circuit: "east-depot" });
  b.entity("switch", 64.5, 24.4, NORTH, { circuit: "east-depot" });

  // Pier office interior lamps + switch.
  b.prop("lantern", 33.5, 4.5, { circuit: "pier-office" });
  b.prop("lantern", 38.5, 4.5, { circuit: "pier-office" });
  b.entity("switch", 36.0, 2.3, SOUTH, { circuit: "pier-office" });

  // Exterior pier & container yard floodlights (sharp shadow casters).
  b.prop("floodlight", 22.5, 4.5, { rot: SOUTH * 0.75, circuit: "north-pier" });
  b.prop("floodlight", 49.5, 4.5, { rot: SOUTH * 1.25, circuit: "north-pier" });
  b.prop("floodlight", 25.5, 18.5, { rot: Math.PI / 4, circuit: "yard-lights" });
  b.prop("floodlight", 46.5, 32.5, { rot: (-3 * Math.PI) / 4, circuit: "yard-lights" });

  // Streetlamps along the dock approaches.
  b.prop("streetlight", 14.5, 12.5, { rot: EAST, scale: 0.85, circuit: "yard-lights" });
  b.prop("streetlight", 57.5, 38.5, { rot: WEST, scale: 0.85, circuit: "yard-lights" });

  // Warehouse interior switchable hanging lanterns.
  b.prop("lantern", 27.5, 41.5, { circuit: "warehouse-w", scale: 1.15 });
  b.prop("lantern", 32.5, 43.5, { circuit: "warehouse-w" });
  b.entity("switch", 23.4, 40.5, EAST, { circuit: "warehouse-w" });

  b.prop("lantern", 39.5, 40.5, { circuit: "warehouse-e" });
  b.prop("lantern", 44.5, 42.5, { circuit: "warehouse-e", scale: 1.15 });
  b.entity("switch", 48.6, 40.5, WEST, { circuit: "warehouse-e" });

  // Back-alley and fuse-box bulkheads.
  b.prop("bulkhead", 35.5, 37 - WALL_FACE, { rot: NORTH, circuit: "warehouse-w" });
  b.prop("bulkhead", 26.5, 47 + WALL_FACE, { rot: SOUTH, circuit: "south-alley" });
  b.prop("bulkhead", 45.5, 47 + WALL_FACE, { rot: SOUTH, circuit: "south-alley" });
  b.entity("switch", 28.5, 47.3, SOUTH, { circuit: "south-alley" });

  // Main Harbor Fuse Box (unnamed circuit: cuts every lamp on the map).
  b.entity("switch", 35.5, 36.6, NORTH, { def: "fuse-box" });

  // ------------------------------------------- weapon racks & dock props ---
  // Team A weapon racks (west dock wall, facing east).
  b.prop("rack", 1.8, 20.5, { rot: EAST, weapon: "m4a4" });
  b.prop("rack", 1.8, 25.5, { rot: EAST, weapon: "mp5sd" });
  b.prop("rack", 1.8, 30.5, { rot: EAST, weapon: "nova" });

  // Team B weapon racks (east depot wall, facing west).
  b.prop("rack", 70.2, 20.5, { rot: WEST, weapon: "ak47" });
  b.prop("rack", 70.2, 25.5, { rot: WEST, weapon: "mp9" });
  b.prop("rack", 70.2, 30.5, { rot: WEST, weapon: "scattergun" });

  // Industrial barrels & dock signage placed clear of doorways and pathways.
  for (const [bx, by] of [
    [15.6, 17.4],
    [24.4, 34.6],
    [47.6, 16.4],
    [56.4, 34.4],
    [23.6, 38.6],
    [48.4, 44.6],
    [15.6, 47.6],
    [56.4, 47.6],
  ] as const) {
    b.prop("barrel", bx, by, { scale: 0.9 });
  }
  b.prop("sign", 14.5, 20.5, { rot: EAST, label: "PIER 4" });
  b.prop("sign", 57.5, 30.5, { rot: WEST, label: "BAY 7" });

  // ------------------------------------------------ team spawns (6 per side) ---
  for (const [sx, sy] of [
    [3, 21],
    [3, 24],
    [3, 27],
    [3, 30],
    [5, 22],
    [5, 29],
  ] as const) {
    b.spawn(0, sx, sy, EAST);
  }
  for (const [sx, sy] of [
    [68, 21],
    [68, 24],
    [68, 27],
    [68, 30],
    [66, 22],
    [66, 29],
  ] as const) {
    b.spawn(1, sx, sy, WEST);
  }

  // ---------------------------------------------------- CTF bases & Beacons ---
  b.entity("flag", 8.5, 15.5, SOUTH, { team: 0 });
  b.entity("flag", 63.5, 15.5, SOUTH, { team: 1 });

  const beacons: readonly (readonly [string, number, number])[] = [
    ["North Pier West", 23.5, 10.5],
    ["North Pier East", 48.5, 10.5],
    ["West Quay", 20.5, 25.5],
    ["Container Yard", 35.5, 25.5],
    ["East Crane Pad", 51.5, 25.5],
    ["South Alley", 35.5, 48.5],
  ];
  for (const [name, x, y] of beacons) b.entity("beacon", x, y, 0, { name });

  // -------------------------------------------------------- callout regions ---
  region(b, "callout", HARBOR_AREAS.westDock, { name: "West Dock" });
  region(b, "callout", HARBOR_AREAS.eastDepot, { name: "East Depot" });
  region(b, "callout", HARBOR_AREAS.northPier, { name: "North Pier" });
  region(b, "callout", HARBOR_AREAS.pierOffice, { name: "Pier Office" });
  region(b, "callout", HARBOR_AREAS.containerYard, { name: "Container Yard" });
  region(b, "callout", HARBOR_AREAS.southWarehouse, { name: "Freight Warehouse" });
  region(b, "callout", rect(23, 38, 12, 8), { name: "West Bay" });
  region(b, "callout", rect(36, 38, 13, 8), { name: "East Bay" });
  region(b, "callout", HARBOR_AREAS.southAlley, { name: "South Alley" });
  region(b, "callout", rect(1, 3, 13, 9), { name: "West Quay" });
  region(b, "callout", rect(58, 3, 13, 9), { name: "East Quay" });
  region(b, "callout", rect(1, 40, 13, 10), { name: "SW Customs" });
  region(b, "callout", rect(58, 40, 13, 10), { name: "SE Customs" });

  // ------------------------------------------------------- bot waypoints ---
  const waypoints: readonly (readonly [number, number])[] = [
    // West dock & exits
    [9, 15],
    [9, 25],
    [9, 35],
    [9, 44],
    [9, 8],
    // North pier & office
    [17, 9],
    [24, 9],
    [28, 5],
    [35, 5],
    [36, 11],
    [43, 5],
    [48, 9],
    [55, 9],
    // Container yard lanes (west, mid, east)
    [15, 19],
    [15, 25],
    [15, 31],
    [20, 25],
    [25, 16],
    [25, 28],
    [30, 21],
    [35, 18],
    [35, 25],
    [35, 33],
    [41, 29],
    [46, 22],
    [46, 34],
    [51, 25],
    [56, 19],
    [56, 25],
    [56, 31],
    // South warehouse interior & bays
    [19, 41],
    [28, 39],
    [28, 42],
    [33, 41],
    [37, 41],
    [43, 39],
    [43, 43],
    [52, 41],
    // South back alley
    [15, 49],
    [29, 48],
    [35, 48],
    [42, 48],
    [56, 49],
    // East depot & exits
    [62, 8],
    [62, 15],
    [62, 25],
    [62, 35],
    [62, 44],
  ];
  for (const [wx, wy] of waypoints) {
    if (!b.isSolid(wx, wy)) b.waypoint(wx, wy);
  }

  return encodeMap(b, {
    id: "harbor",
    name: "Night Harbor",
    radarRange: 42,
    modes: [...FIGHT_MODES, ...CTF_MODES, ...BEACON_MODES, ...NIGHT_MODES],
  });
}

export const HARBOR: MapDef = buildHarbor();

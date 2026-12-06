/**
 * Frostpeak Outpost: a 68 x 48 high-altitude alpine communications and supply
 * base built for snow, blizzard, and twilight/day tactical fights.
 *
 * Team A spawns at the west helipad landing bunker; Team B spawns at the east
 * supply compound. Three alpine lanes connect them:
 *  - north: worn ridge trail flanked by two warm timber-plank cabins
 *    (FLOOR.planks, covered interiors, wooden back doors, warm hanging
 *    lanterns contrasting outdoor snow);
 *  - middle: stone-paved watchtower & relay courtyard with a hollow concrete
 *    relay tower core (radome on roof, four wide portals), low concrete and
 *    sandbag fighting positions, and diagonal floodlights;
 *  - south: a tall reinforced concrete comms bunker with wide breach entries,
 *    unlocked steel rear doors opening onto a snow-swept lower gorge pass,
 *    warm interior lamps, and an exterior outpost fuse box.
 *
 * Suited for open fights, Capture the Flag, and Beacon.
 */
import { building, encodeMap, helipad, MapBuilder, rect, type Rect } from "./builder";
import { BEACON_MODES, CTF_MODES, FIGHT_MODES } from "./modes";
import { TILE_FLAG, type MapDef } from "../sim/map-types";

export const FROSTPEAK_SIZE = { w: 68, h: 48 } as const;

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;
const WALL_FACE = 0.02;

/** Named tactical areas (tile rectangles, x0/y0 inclusive, x1/y1 exclusive). */
export const FROSTPEAK_AREAS = {
  westBunker: rect(1, 12, 12, 24),
  eastCompound: rect(55, 12, 12, 24),
  northRidge: rect(13, 2, 42, 5),
  westCabin: rect(17, 7, 13, 8),
  eastCabin: rect(38, 7, 13, 8),
  relayCourtyard: rect(22, 17, 24, 14),
  watchtower: rect(31, 21, 6, 6),
  southBunker: rect(24, 34, 20, 8),
  southGorge: rect(13, 42, 42, 5),
} as const satisfies Readonly<Record<string, Rect>>;

const region = (b: MapBuilder, kind: "callout" | "buy-zone", r: Rect, params: Readonly<Record<string, string | number>>): void => {
  b.entity(kind, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0, { w: r.x1 - r.x0, h: r.y1 - r.y0, ...params });
};

/** Build Frostpeak Outpost deterministically via MapBuilder. */
export function buildFrostpeak(): MapDef {
  const b = new MapBuilder(FROSTPEAK_SIZE.w, FROSTPEAK_SIZE.h, 0xf4057b, "gravel");

  // Outer alpine cliff wall perimeter (closed border).
  b.ring(rect(0, 0, FROSTPEAK_SIZE.w, FROSTPEAK_SIZE.h), "tall", { wall: "rock", roof: "stone", trim: false });

  // Natural rocky buttresses tucked into the four corners (stepped rock with rubble fringe).
  for (const [cx, cy] of [
    [1, 1],
    [65, 1],
    [1, 45],
    [65, 45],
  ] as const) {
    b.block(rect(cx, cy, 2, 2), "wall", { wall: "rock", roof: "stone" });
  }
  b.flag(rect(1, 1, 66, 2), TILE_FLAG.Rubble, true, (x, y) => b.isOpen(x, y));
  b.flag(rect(1, 45, 66, 2), TILE_FLAG.Rubble, true, (x, y) => b.isOpen(x, y));

  // ------------------------------------------------------- floor surfaces ---
  // Worn mountain foot trails along the north ridge and south gorge.
  b.ground(rect(12, 3, 44, 3), "earth");
  b.ground(rect(12, 43, 44, 3), "earth");

  // West helipad landing apron (Team A) and east supply motor pool (Team B).
  b.ground(rect(1, 12, 12, 24), "concrete", { cracks: true });
  helipad(b, 3, 19, 9, "concrete");
  b.ground(rect(55, 12, 12, 24), "concrete", { cracks: true });
  b.flag(rect(57, 19, 7, 10), TILE_FLAG.Bay);

  // Central stone-paved watchtower & relay courtyard.
  b.ground(rect(22, 17, 24, 14), "stone", { cracks: true });
  // Concrete walkways linking the courtyard to bunkers and spawn aprons.
  b.ground(rect(13, 22, 9, 4), "stone");
  b.ground(rect(46, 22, 9, 4), "stone");
  b.ground(rect(32, 14, 4, 3), "stone");
  b.ground(rect(32, 31, 4, 3), "stone");

  // ------------------------------------------------ spawn yard structures ---
  // Covered reinforced concrete shelters at west and east spawn backs.
  b.cover(rect(1, 14, 4, 20));
  b.cover(rect(63, 14, 4, 20));
  for (const py of [14, 23, 33]) {
    b.block(rect(4, py, 1, 1), "wall", { wall: "concrete", roof: "concrete", covered: true });
    b.block(rect(63, py, 1, 1), "wall", { wall: "concrete", roof: "concrete", covered: true });
  }
  // Blast walls shielding spawns from direct cross-map fire while keeping wide exits.
  b.block(rect(12, 13, 1, 4), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(12, 31, 1, 4), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(55, 13, 1, 4), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(55, 31, 1, 4), "wall", { wall: "concrete", roof: "concrete", trim: true });

  // ----------------------------------------- north timber plank cabins ---
  building(b, FROSTPEAK_AREAS.westCabin, {
    height: "wall",
    wall: "crate",
    roof: "planks",
    hollow: "planks",
    doors: [
      { x: 22, y: 14, w: 3 },
      { x: 17, y: 10, w: 2 },
      { x: 23, y: 7, w: 1 },
    ],
  });
  b.entity("door", 23.5, 7.5, NORTH, { def: "wooden-door", locked: false });
  b.ground(rect(21, 15, 5, 2), "planks");
  b.block(rect(20, 8, 2, 1), "low", { wall: "crate" });
  b.block(rect(27, 13, 2, 1), "low", { wall: "crate" });

  building(b, FROSTPEAK_AREAS.eastCabin, {
    height: "wall",
    wall: "crate",
    roof: "planks",
    hollow: "planks",
    doors: [
      { x: 43, y: 14, w: 3 },
      { x: 50, y: 10, w: 2 },
      { x: 44, y: 7, w: 1 },
    ],
  });
  b.entity("door", 44.5, 7.5, NORTH, { def: "wooden-door", locked: false });
  b.ground(rect(42, 15, 5, 2), "planks");
  b.block(rect(46, 8, 2, 1), "low", { wall: "crate" });
  b.block(rect(39, 13, 2, 1), "low", { wall: "crate" });

  // Ridge checkpoint & flank sandbags.
  b.block(rect(33, 11, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(14, 7, 1, 2), "low", { wall: "sandbag" });
  b.block(rect(53, 7, 1, 2), "low", { wall: "sandbag" });

  // -------------------------------------- central watchtower & courtyard ---
  building(b, FROSTPEAK_AREAS.watchtower, {
    height: "tall",
    wall: "concrete",
    roof: "concrete",
    trim: true,
    hollow: "metal",
    doors: [
      { x: 33, y: 21, w: 2 },
      { x: 33, y: 26, w: 2 },
      { x: 31, y: 23, w: 2 },
      { x: 36, y: 23, w: 2 },
    ],
    domes: [[31, 21]],
    vents: [[36, 26]],
  });

  // Low concrete & sandbag fighting positions around courtyard approaches (leaving beacons clear).
  b.block(rect(16, 20, 1, 3), "low", { wall: "sandbag" });
  b.block(rect(16, 26, 2, 1), "low", { wall: "concrete" });
  b.block(rect(51, 25, 1, 3), "low", { wall: "sandbag" });
  b.block(rect(50, 21, 2, 1), "low", { wall: "concrete" });
  b.block(rect(27, 18, 2, 1), "low", { wall: "concrete" });
  b.block(rect(39, 18, 2, 1), "low", { wall: "concrete" });
  b.block(rect(27, 29, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(39, 29, 2, 1), "low", { wall: "sandbag" });

  // ----------------------------------------- south concrete comms bunker ---
  building(b, FROSTPEAK_AREAS.southBunker, {
    height: "tall",
    wall: "concrete",
    roof: "concrete",
    trim: true,
    hollow: "concrete",
    doors: [
      { x: 24, y: 37, w: 2 },
      { x: 43, y: 37, w: 2 },
      { x: 33, y: 34, w: 2 },
      { x: 29, y: 41, w: 1 },
      { x: 38, y: 41, w: 1 },
    ],
    vents: [
      [25, 34],
      [42, 34],
    ],
  });
  // Unlocked steel rear doors into the south gorge pass.
  b.entity("door", 29.5, 41.5, SOUTH, { def: "steel-door", locked: false });
  b.entity("door", 38.5, 41.5, SOUTH, { def: "steel-door", locked: false });

  // Interior bunker cover with wide navigation aisles.
  b.block(rect(29, 37, 2, 1), "low", { wall: "concrete" });
  b.block(rect(37, 37, 2, 1), "low", { wall: "crate" });

  // Lower gravel yard fighting positions (clear of West/East Gorge beacons).
  b.block(rect(15, 35, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(51, 35, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(15, 42, 2, 1), "low", { wall: "crate" });
  b.block(rect(51, 42, 2, 1), "low", { wall: "crate" });

  // ------------------------------------------------ lighting & switches ---
  // Warm interior spawn bunker lanterns.
  b.prop("lantern", 2.5, 19.5, { circuit: "west-bunker" });
  b.prop("lantern", 2.5, 28.5, { circuit: "west-bunker" });
  b.entity("switch", 4.5, 22.4, NORTH, { circuit: "west-bunker" });

  b.prop("lantern", 65.5, 19.5, { circuit: "east-bunker" });
  b.prop("lantern", 65.5, 28.5, { circuit: "east-bunker" });
  b.entity("switch", 63.5, 22.4, NORTH, { circuit: "east-bunker" });

  // Warm timber cabin lanterns (glowing out onto snowy porches & melting snow).
  b.prop("lantern", 20.5, 11.5, { circuit: "west-cabin", scale: 1.1 });
  b.prop("lantern", 26.5, 10.5, { circuit: "west-cabin", scale: 1.1 });
  b.entity("switch", 21.5, 13.4, NORTH, { circuit: "west-cabin" });

  b.prop("lantern", 41.5, 10.5, { circuit: "east-cabin", scale: 1.1 });
  b.prop("lantern", 47.5, 11.5, { circuit: "east-cabin", scale: 1.1 });
  b.entity("switch", 46.5, 13.4, NORTH, { circuit: "east-cabin" });

  // Watchtower core lamp & courtyard exterior floodlights.
  b.prop("lantern", 34.0, 24.0, { circuit: "relay", scale: 1.2 });
  b.prop("floodlight", 28.5, 19.5, { rot: Math.PI / 4, circuit: "courtyard" });
  b.prop("floodlight", 39.5, 28.5, { rot: (-3 * Math.PI) / 4, circuit: "courtyard" });
  b.prop("floodlight", 34.0, 8.5, { rot: SOUTH, circuit: "courtyard" });

  // South comms bunker warm interior lanterns & exterior bulkheads.
  b.prop("lantern", 28.5, 38.5, { circuit: "south-bunker", scale: 1.15 });
  b.prop("lantern", 39.5, 38.5, { circuit: "south-bunker", scale: 1.15 });
  b.entity("switch", 25.4, 36.5, EAST, { circuit: "south-bunker" });

  b.prop("bulkhead", 30.5, 34 - WALL_FACE, { rot: NORTH, circuit: "south-bunker" });
  b.prop("bulkhead", 33.5, 42 + WALL_FACE, { rot: SOUTH, circuit: "south-bunker" });

  // Main Outpost Fuse Box on south bunker's north wall.
  b.entity("switch", 30.5, 33.6, NORTH, { def: "fuse-box" });

  // ------------------------------------------- weapon racks & alpine props ---
  // Team A weapon racks (west bunker wall, facing east).
  b.prop("rack", 1.8, 16.5, { rot: EAST, weapon: "carbine" });
  b.prop("rack", 1.8, 23.5, { rot: EAST, weapon: "longshot" });
  b.prop("rack", 1.8, 30.5, { rot: EAST, weapon: "scattergun" });

  // Team B weapon racks (east compound wall, facing west).
  b.prop("rack", 66.2, 16.5, { rot: WEST, weapon: "m4a4" });
  b.prop("rack", 66.2, 23.5, { rot: WEST, weapon: "ssg08" });
  b.prop("rack", 66.2, 30.5, { rot: WEST, weapon: "mp9" });

  // Supply barrels & outpost signs clear of lanes and doors.
  for (const [bx, by] of [
    [13.6, 15.4],
    [54.4, 15.4],
    [13.6, 32.4],
    [54.4, 32.4],
    [25.6, 35.6],
    [42.4, 35.6],
  ] as const) {
    b.prop("barrel", bx, by, { scale: 0.9 });
  }
  b.prop("sign", 13.5, 20.5, { rot: EAST, label: "PAD A" });
  b.prop("sign", 54.5, 27.5, { rot: WEST, label: "DEPOT" });

  // ------------------------------------------------ team spawns (6 per side) ---
  for (const [sx, sy] of [
    [3, 17],
    [3, 21],
    [3, 25],
    [3, 29],
    [5, 19],
    [5, 27],
  ] as const) {
    b.spawn(0, sx, sy, EAST);
  }
  for (const [sx, sy] of [
    [64, 17],
    [64, 21],
    [64, 25],
    [64, 29],
    [62, 19],
    [62, 27],
  ] as const) {
    b.spawn(1, sx, sy, WEST);
  }

  // ---------------------------------------------------- CTF bases & Beacons ---
  b.entity("flag", 9.5, 14.5, SOUTH, { team: 0 });
  b.entity("flag", 58.5, 14.5, SOUTH, { team: 1 });

  const beacons: readonly (readonly [string, number, number])[] = [
    ["North Ridge", 33.5, 4.5],
    ["West Courtyard", 24.5, 23.5],
    ["East Courtyard", 43.5, 23.5],
    ["West Gorge", 19.5, 38.5],
    ["East Gorge", 48.5, 38.5],
    ["South Pass", 33.5, 44.5],
  ];
  for (const [name, x, y] of beacons) b.entity("beacon", x, y, 0, { name });

  // -------------------------------------------------------- callout regions ---
  region(b, "callout", FROSTPEAK_AREAS.westBunker, { name: "West Helipad" });
  region(b, "callout", FROSTPEAK_AREAS.eastCompound, { name: "East Compound" });
  region(b, "callout", FROSTPEAK_AREAS.northRidge, { name: "North Ridge" });
  region(b, "callout", FROSTPEAK_AREAS.westCabin, { name: "West Cabin" });
  region(b, "callout", FROSTPEAK_AREAS.eastCabin, { name: "East Cabin" });
  region(b, "callout", rect(30, 7, 8, 9), { name: "North Gap" });
  region(b, "callout", FROSTPEAK_AREAS.relayCourtyard, { name: "Relay Courtyard" });
  region(b, "callout", FROSTPEAK_AREAS.watchtower, { name: "Watchtower" });
  region(b, "callout", FROSTPEAK_AREAS.southBunker, { name: "Comms Bunker" });
  region(b, "callout", FROSTPEAK_AREAS.southGorge, { name: "South Gorge" });
  region(b, "callout", rect(13, 33, 11, 10), { name: "West Gorge" });
  region(b, "callout", rect(44, 33, 11, 10), { name: "East Gorge" });
  region(b, "callout", rect(1, 3, 12, 9), { name: "NW Overlook" });
  region(b, "callout", rect(55, 3, 12, 9), { name: "NE Overlook" });

  // ------------------------------------------------------- bot waypoints ---
  const waypoints: readonly (readonly [number, number])[] = [
    // West & east spawn exits
    [9, 14],
    [9, 23],
    [9, 34],
    [9, 8],
    [9, 41],
    [58, 14],
    [58, 23],
    [58, 34],
    [58, 8],
    [58, 41],
    // North ridge & timber cabins
    [15, 4],
    [23, 4],
    [33, 4],
    [44, 4],
    [52, 4],
    [23, 11],
    [23, 15],
    [34, 13],
    [44, 11],
    [44, 15],
    // Relay courtyard & watchtower
    [18, 18],
    [18, 24],
    [18, 30],
    [24, 23],
    [33, 18],
    [34, 24],
    [33, 29],
    [43, 23],
    [49, 18],
    [49, 24],
    [49, 30],
    // South bunker & lower gorge
    [20, 38],
    [27, 38],
    [33, 36],
    [34, 39],
    [40, 38],
    [47, 38],
    [20, 44],
    [29, 44],
    [34, 44],
    [39, 44],
    [47, 44],
  ];
  for (const [wx, wy] of waypoints) {
    if (!b.isSolid(wx, wy)) b.waypoint(wx, wy);
  }

  return encodeMap(b, {
    id: "frostpeak",
    name: "Frostpeak",
    radarRange: 40,
    modes: [...FIGHT_MODES, ...CTF_MODES, ...BEACON_MODES],
  });
}

export const FROSTPEAK: MapDef = buildFrostpeak();

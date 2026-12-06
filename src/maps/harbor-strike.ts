/**
 * Harbor Strike: a 72 x 52 competitive 5v5 bomb-defusal map set in the
 * twilight Harbor dockyard biome.
 *
 * Attackers (team 0) spawn in the South Customs yard; Defenders (team 1) spawn
 * on the North Quay between the two bomb sites:
 *  - Site A (Container Crane Pier, west): open timber-and-concrete quay pad
 *    with crane cargo cover, reached via West Pier, West Connector from Mid,
 *    and the North-West Quay rotate.
 *  - Mid Container Alley (center): corrugated shipping container canyon with
 *    a cross-smoke mid-doors sightline, crouch-cover crates/sandbags, and
 *    upper/lower flank connectors to both sites.
 *  - Site B (Bonded Warehouse, east): covered concrete freight warehouse with
 *    wide loading bays from East Loading Dock, a Mid-to-B East Connector
 *    doorway, an East Dock back-catwalk flank, and a North-East Defender bay.
 *
 * Includes switchable dockyard floodlights, a master fuse box, tactical
 * 0.95 m crouch cover, and complete callout coverage. Suited for Strike,
 * Strike Practice, TDM, DM, Elimination, and Sandbox.
 */
import { building, encodeMap, MapBuilder, rect, type Rect } from "./builder";
import { FIGHT_MODES, STRIKE_MODES } from "./modes";
import { TILE_FLAG, type MapDef } from "../sim/map-types";

export const HARBOR_STRIKE_SIZE = { w: 72, h: 52, seed: 0x4a5b571c } as const;

/** Radar range for Harbor Strike (m): covers a site and its immediate approaches. */
export const HARBOR_STRIKE_RADAR_RANGE = 30;

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;

export const HARBOR_STRIKE_SIDE = { attackers: 0, defenders: 1 } as const;

/** Bomb sites (x0/y0 inclusive, x1/y1 exclusive). */
export const HARBOR_STRIKE_SITES = {
  A: rect(5, 11, 11, 9),
  B: rect(54, 11, 12, 10),
} as const satisfies Readonly<Record<string, Rect>>;

export type HarborStrikeSiteName = keyof typeof HARBOR_STRIKE_SITES;

/** Buy zones (one per side, containing all of that side's spawns). */
export const HARBOR_STRIKE_BUY_ZONES = {
  attackers: rect(24, 43, 24, 7),
  defenders: rect(26, 2, 20, 7),
} as const satisfies Readonly<Record<string, Rect>>;

/** Named tactical areas (tile rectangles, x0/y0 inclusive, x1/y1 exclusive). */
export const HARBOR_STRIKE_AREAS = {
  defendersSpawn: rect(26, 1, 20, 8),
  northWestQuay: rect(1, 1, 25, 8),
  northEastQuay: rect(46, 1, 25, 8),
  siteA: rect(1, 9, 18, 13),
  westPier: rect(1, 22, 18, 20),
  southWestYard: rect(1, 42, 23, 9),
  westConnector: rect(19, 14, 7, 5),
  westLowerLink: rect(19, 28, 7, 4),
  southWestCross: rect(19, 38, 7, 4),
  midAlley: rect(26, 9, 20, 33),
  midDoors: rect(33, 19, 6, 4),
  eastConnector: rect(46, 14, 6, 5),
  eastLowerLink: rect(46, 28, 6, 4),
  southEastCross: rect(46, 38, 6, 4),
  siteB: rect(52, 9, 16, 14),
  eastCatwalk: rect(68, 9, 3, 14),
  eastLoadingDock: rect(52, 23, 19, 19),
  southEastYard: rect(48, 42, 23, 9),
  attackersSpawn: rect(24, 42, 24, 9),
} as const satisfies Readonly<Record<string, Rect>>;

/** Painted site letters (3 x 5 pixel glyphs on open floor tiles). */
const GLYPH: Readonly<Record<HarborStrikeSiteName, readonly string[]>> = {
  A: [" # ", "# #", "###", "# #", "# #"],
  B: ["## ", "# #", "## ", "# #", "## "],
};

function paintLetter(b: MapBuilder, x0: number, y0: number, name: HarborStrikeSiteName): void {
  const rows = GLYPH[name];
  for (let dy = 0; dy < rows.length; dy++) {
    const row = rows[dy]!;
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === "#" && !b.isSolid(x0 + dx, y0 + dy)) b.flag(rect(x0 + dx, y0 + dy, 1, 1), TILE_FLAG.Paint);
    }
  }
}

const region = (
  b: MapBuilder,
  kind: "callout" | "buy-zone" | "site",
  r: Rect,
  params: Readonly<Record<string, string | number>>,
): void => {
  b.entity(kind, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0, { w: r.x1 - r.x0, h: r.y1 - r.y0, ...params });
};

/** Build Harbor Strike deterministically via MapBuilder. */
export function buildHarborStrike(): MapDef {
  const b = new MapBuilder(HARBOR_STRIKE_SIZE.w, HARBOR_STRIKE_SIZE.h, HARBOR_STRIKE_SIZE.seed, "asphalt");

  // Outer concrete seawall perimeter (closed border).
  b.ring(rect(0, 0, HARBOR_STRIKE_SIZE.w, HARBOR_STRIKE_SIZE.h), "tall", { wall: "concrete", roof: "concrete", trim: true });

  // ------------------------------------------------------- floor surfaces ---
  // West waterfront timber pier & crane apron.
  b.ground(rect(1, 1, 5, 50), "planks", { cracks: true });
  b.ground(rect(6, 1, 13, 41), "concrete", { cracks: true });
  // North Quay concrete apron (Defender spawn & site rotates).
  b.ground(rect(19, 1, 52, 8), "concrete", { cracks: true });
  // East dockyard concrete & back catwalk.
  b.ground(rect(52, 9, 19, 14), "concrete", { cracks: true });
  b.ground(rect(68, 9, 3, 14), "metal");
  // Connectors & haul lanes.
  b.ground(rect(19, 14, 7, 5), "concrete");
  b.ground(rect(46, 14, 6, 5), "concrete");
  b.ground(rect(24, 42, 24, 9), "concrete", { cracks: true });
  // Painted haul lanes down Mid & East Loading Dock.
  b.flag(rect(35, 10, 2, 31), TILE_FLAG.Lane);
  b.flag(rect(58, 24, 2, 17), TILE_FLAG.Lane);

  // ------------------------------------------------ spawn yard canopies ---
  // Defenders' North Quay canopy (north edge, open south).
  b.cover(rect(30, 1, 12, 3));
  for (const px of [30, 41]) b.block(rect(px, 3, 1, 1), "wall", { wall: "metal", roof: "metal", covered: true });
  // Attackers' South Customs canopy (south edge, open north).
  b.cover(rect(29, 48, 14, 3));
  for (const px of [29, 42]) b.block(rect(px, 48, 1, 1), "wall", { wall: "metal", roof: "metal", covered: true });

  // --------------------------------------------- lane divider structures ---
  // West dividers separating West Pier / Site A from Mid Container Alley.
  // Leaves West Connector (y: 14..18) and West Lower Link (y: 28..31) open.
  b.block(rect(19, 9, 7, 5), "tall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(19, 19, 7, 9), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(19, 32, 7, 6), "wall", { wall: "metal", roof: "metal", trim: true });

  // East dividers separating Mid Container Alley from Site B / East Loading Dock.
  // Leaves East Connector (y: 14..18) and East Lower Link (y: 28..31) open.
  b.block(rect(46, 9, 6, 5), "tall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(46, 19, 6, 9), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(46, 32, 6, 6), "wall", { wall: "metal", roof: "metal", trim: true });

  // -------------------------------------- Site A: Container Crane Pier (west) ---
  // Crane gantry base & protective pier headwalls (keeps North-West Quay & West Pier entries wide).
  b.block(rect(1, 9, 3, 2), "wall", { wall: "concrete", roof: "concrete", trim: true });
  b.block(rect(15, 9, 3, 2), "wall", { wall: "metal", roof: "metal", trim: true });
  // Crane container dividing A site sightlines (leaves site centre open for plants).
  b.block(rect(12, 11, 3, 2), "wall", { wall: "metal", roof: "metal", trim: true });
  // Tactical crouch-cover crates & sandbags on Site A.
  b.block(rect(5, 13, 2, 1), "low", { wall: "crate" });
  b.block(rect(7, 18, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(14, 17, 1, 2), "low", { wall: "crate" });

  // ----------------------------------------- West Pier Lane (south-west) ---
  b.block(rect(7, 26, 4, 3), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(11, 34, 4, 2), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(3, 24, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(14, 25, 2, 1), "low", { wall: "crate" });
  b.block(rect(4, 32, 2, 1), "low", { wall: "crate" });
  b.block(rect(7, 39, 3, 1), "low", { wall: "sandbag" });
  // South-west customs gatehouse corner.
  b.block(rect(15, 42, 4, 3), "wall", { wall: "concrete", roof: "concrete", trim: true });

  // ---------------------------------------- Mid Container Alley (center) ---
  // Mid-doors container choke at y: 20..22 with a 4-tile cross-smoke/sightline gap (x: 34..38).
  b.block(rect(28, 20, 6, 2), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(38, 20, 6, 2), "wall", { wall: "metal", roof: "metal", trim: true });
  // Staggered lower-mid shipping containers.
  b.block(rect(29, 29, 5, 3), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(38, 30, 5, 3), "wall", { wall: "metal", roof: "metal", trim: true });
  // Defender North-Mid sightline shield & mid tactical crouch cover.
  b.block(rect(34, 10, 4, 1), "low", { wall: "sandbag" });
  b.block(rect(30, 14, 2, 1), "low", { wall: "crate" });
  b.block(rect(40, 14, 2, 1), "low", { wall: "crate" });
  b.block(rect(35, 25, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(34, 37, 4, 1), "low", { wall: "sandbag" });
  b.block(rect(27, 36, 2, 1), "low", { wall: "crate" });
  b.block(rect(43, 36, 2, 1), "low", { wall: "crate" });

  // ------------------------------------ Site B: Bonded Warehouse (east) ---
  building(b, rect(52, 9, 16, 14), {
    height: "tall",
    wall: "concrete",
    roof: "concrete",
    trim: true,
    hollow: "concrete",
    doors: [
      { x: 58, y: 9, w: 4 }, // North Quay Defender bay
      { x: 52, y: 15, w: 3 }, // East Connector from Mid
      { x: 58, y: 22, w: 5 }, // South Main Loading Bay
      { x: 67, y: 15, w: 2 }, // East Back Catwalk flank
    ],
    vents: [
      [54, 9],
      [65, 9],
      [54, 22],
      [65, 22],
    ],
  });
  // Interior cover inside Bonded Warehouse (leaves site centre & >= 75 % of Site B open).
  b.block(rect(62, 12, 2, 2), "low", { wall: "crate", covered: true });
  b.block(rect(55, 12, 2, 1), "low", { wall: "metal", covered: true });
  b.block(rect(63, 18, 2, 1), "low", { wall: "crate", covered: true });
  b.block(rect(55, 19, 2, 1), "low", { wall: "sandbag", covered: true });

  // ------------------------------------- East Loading Dock (south-east) ---
  b.block(rect(54, 28, 5, 3), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(61, 34, 5, 3), "wall", { wall: "metal", roof: "metal", trim: true });
  b.block(rect(63, 25, 2, 1), "low", { wall: "crate" });
  b.block(rect(56, 25, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(54, 35, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(61, 40, 3, 1), "low", { wall: "crate" });
  // South-east customs gatehouse corner.
  b.block(rect(53, 42, 4, 3), "wall", { wall: "concrete", roof: "concrete", trim: true });

  // North Quay tactical cover.
  b.block(rect(22, 4, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(48, 4, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(14, 4, 2, 1), "low", { wall: "crate" });
  b.block(rect(56, 4, 2, 1), "low", { wall: "crate" });

  // -------------------------------------------- paint bomb sites A & B ---
  b.flag(HARBOR_STRIKE_SITES.A, TILE_FLAG.Bay);
  b.flag(HARBOR_STRIKE_SITES.B, TILE_FLAG.Bay);
  paintLetter(b, 6, 13, "A");
  paintLetter(b, 55, 14, "B");

  // ---------------------------------------- switchable floodlights & lamps ---
  // North Quay & Defender Spawn canopy.
  b.prop("lantern", 33.5, 2.2, { circuit: "north-quay" });
  b.prop("lantern", 38.5, 2.2, { circuit: "north-quay" });
  b.entity("switch", 30.5, 4.4, SOUTH, { circuit: "north-quay" });

  // South Customs & Attacker Spawn canopy.
  b.prop("lantern", 33.5, 49.5, { circuit: "south-customs" });
  b.prop("lantern", 38.5, 49.5, { circuit: "south-customs" });
  b.entity("switch", 29.5, 47.5, NORTH, { circuit: "south-customs" });

  // Site A Container Crane Pier floodlights (switchable).
  b.prop("floodlight", 4.5, 10.5, { rot: Math.PI / 4, circuit: "site-a" });
  b.prop("floodlight", 17.5, 20.5, { rot: (-3 * Math.PI) / 4, circuit: "site-a" });
  b.entity("switch", 18.5, 11.5, WEST, { circuit: "site-a" });

  // Mid Container Alley floodlights (switchable).
  b.prop("floodlight", 27.5, 18.5, { rot: SOUTH * 0.75, circuit: "mid-alley" });
  b.prop("floodlight", 44.5, 34.5, { rot: NORTH * 1.25, circuit: "mid-alley" });
  b.entity("switch", 26.5, 23.5, EAST, { circuit: "mid-alley" });

  // Site B Bonded Warehouse interior hanging lanterns (switchable).
  b.prop("lantern", 56.5, 13.5, { circuit: "site-b", scale: 1.15 });
  b.prop("lantern", 64.5, 14.5, { circuit: "site-b", scale: 1.15 });
  b.prop("lantern", 56.5, 19.5, { circuit: "site-b" });
  b.prop("lantern", 64.5, 19.5, { circuit: "site-b" });
  b.entity("switch", 53.5, 19.5, EAST, { circuit: "site-b" });

  // West Pier & East Loading Dock floodlights + switches.
  b.prop("floodlight", 3.5, 37.5, { rot: -Math.PI / 4, circuit: "west-pier" });
  b.prop("streetlight", 17.5, 37.5, { rot: WEST, scale: 0.85, circuit: "west-pier" });
  b.entity("switch", 18.5, 35.5, WEST, { circuit: "west-pier" });

  b.prop("floodlight", 67.5, 26.5, { rot: (3 * Math.PI) / 4, circuit: "east-dock" });
  b.prop("streetlight", 53.5, 37.5, { rot: EAST, scale: 0.85, circuit: "east-dock" });
  b.entity("switch", 52.5, 35.5, EAST, { circuit: "east-dock" });

  // Master Dockyard Fuse Box (cuts every floodlight & lantern on the map).
  b.entity("switch", 31.5, 28.6, NORTH, { def: "fuse-box" });

  // ------------------------------------------------ dockyard props & signs ---
  for (const [bx, by] of [
    [13.5, 12.5],
    [4.5, 20.5],
    [27.5, 12.5],
    [44.5, 12.5],
    [53.5, 11.5],
    [66.5, 20.5],
    [14.5, 39.5],
    [57.5, 39.5],
  ] as const) {
    if (!b.isSolid(Math.floor(bx), Math.floor(by))) b.prop("barrel", bx, by, { scale: 0.9 });
  }
  b.prop("sign", 18.5, 13.5, { rot: WEST, label: "SITE A" });
  b.prop("sign", 51.5, 13.5, { rot: EAST, label: "SITE B" });
  b.prop("sign", 35.5, 41.5, { rot: NORTH, label: "MID" });

  // ------------------------------------------ spawns (8 per side, >= 5) ---
  for (const [sx, sy] of [
    [28, 45],
    [32, 45],
    [36, 45],
    [40, 45],
    [44, 45],
    [30, 47],
    [36, 47],
    [42, 47],
  ] as const) {
    b.spawn(HARBOR_STRIKE_SIDE.attackers, sx, sy, NORTH);
  }
  for (const [sx, sy] of [
    [29, 4],
    [33, 4],
    [37, 4],
    [41, 4],
    [31, 7],
    [35, 7],
    [39, 7],
    [43, 7],
  ] as const) {
    b.spawn(HARBOR_STRIKE_SIDE.defenders, sx, sy, SOUTH);
  }

  // ----------------------------------- Strike regions: buy zones & sites ---
  region(b, "buy-zone", HARBOR_STRIKE_BUY_ZONES.attackers, { team: HARBOR_STRIKE_SIDE.attackers });
  region(b, "buy-zone", HARBOR_STRIKE_BUY_ZONES.defenders, { team: HARBOR_STRIKE_SIDE.defenders });
  region(b, "site", HARBOR_STRIKE_SITES.A, { name: "A" });
  region(b, "site", HARBOR_STRIKE_SITES.B, { name: "B" });

  // ------------------------------------------------------- callout regions ---
  // Broad coverage first, then specific callouts on top (smallest wins).
  region(b, "callout", HARBOR_STRIKE_AREAS.defendersSpawn, { name: "Defenders' Spawn" });
  region(b, "callout", HARBOR_STRIKE_AREAS.northWestQuay, { name: "North-West Quay" });
  region(b, "callout", HARBOR_STRIKE_AREAS.northEastQuay, { name: "North-East Quay" });
  region(b, "callout", HARBOR_STRIKE_AREAS.siteA, { name: "Site A · Crane Pier" });
  region(b, "callout", HARBOR_STRIKE_AREAS.westPier, { name: "West Pier" });
  region(b, "callout", HARBOR_STRIKE_AREAS.southWestYard, { name: "South-West Yard" });
  region(b, "callout", HARBOR_STRIKE_AREAS.westConnector, { name: "West Connector" });
  region(b, "callout", HARBOR_STRIKE_AREAS.westLowerLink, { name: "West Container Alley" });
  region(b, "callout", HARBOR_STRIKE_AREAS.southWestCross, { name: "South-West Cross" });
  region(b, "callout", HARBOR_STRIKE_AREAS.midAlley, { name: "Mid Container Alley" });
  region(b, "callout", HARBOR_STRIKE_AREAS.midDoors, { name: "Mid Doors" });
  region(b, "callout", HARBOR_STRIKE_AREAS.eastConnector, { name: "East Connector" });
  region(b, "callout", HARBOR_STRIKE_AREAS.eastLowerLink, { name: "East Container Alley" });
  region(b, "callout", HARBOR_STRIKE_AREAS.southEastCross, { name: "South-East Cross" });
  region(b, "callout", HARBOR_STRIKE_AREAS.siteB, { name: "Site B · Bonded Warehouse" });
  region(b, "callout", HARBOR_STRIKE_AREAS.eastCatwalk, { name: "East Catwalk" });
  region(b, "callout", HARBOR_STRIKE_AREAS.eastLoadingDock, { name: "East Loading Dock" });
  region(b, "callout", HARBOR_STRIKE_AREAS.southEastYard, { name: "South-East Yard" });
  region(b, "callout", HARBOR_STRIKE_AREAS.attackersSpawn, { name: "Attackers' Spawn" });

  // ------------------------------------------------------- bot waypoints ---
  const waypoints: readonly (readonly [number, number])[] = [
    // Defenders' Quay & rotates
    [10, 5],
    [18, 6],
    [28, 6],
    [36, 6],
    [44, 6],
    [54, 6],
    [60, 6],
    [69, 6],
    // Site A (Container Crane Pier)
    [8, 12],
    [8, 16],
    [12, 12],
    [12, 18],
    [16, 15],
    // West Connector & West Pier
    [22, 16],
    [8, 22],
    [13, 22],
    [5, 28],
    [14, 28],
    [22, 29],
    [8, 34],
    [16, 35],
    [10, 44],
    [18, 46],
    // Mid Container Alley
    [30, 12],
    [36, 12],
    [42, 12],
    [28, 17],
    [36, 17],
    [44, 17],
    [36, 21],
    [31, 25],
    [36, 26],
    [41, 25],
    [27, 30],
    [36, 30],
    [44, 30],
    [30, 35],
    [36, 35],
    [42, 35],
    [30, 40],
    [36, 40],
    [42, 40],
    // East Connector & Site B (Bonded Warehouse)
    [49, 16],
    [55, 16],
    [58, 12],
    [61, 12],
    [61, 19],
    [56, 19],
    [65, 16],
    [69, 16],
    [69, 24],
    // East Loading Dock & South-East
    [49, 29],
    [60, 24],
    [60, 29],
    [66, 30],
    [55, 33],
    [58, 38],
    [65, 42],
    [56, 46],
    // Attackers' South Customs
    [26, 44],
    [36, 44],
    [46, 44],
  ];
  for (const [wx, wy] of waypoints) {
    if (!b.isSolid(wx, wy)) b.waypoint(wx, wy);
  }

  return encodeMap(b, {
    id: "harbor-strike",
    name: "Harbor Strike",
    radarRange: HARBOR_STRIKE_RADAR_RANGE,
    modes: [...STRIKE_MODES, ...FIGHT_MODES],
  });
}

export const HARBOR_STRIKE: MapDef = buildHarborStrike();

/**
 * The town's quarters between its streets (town.ts lays the wall, the
 * streets, the plaza and the spawn square):
 *  - north-west: the covered bazaar — three aisles between rows of pillars,
 *    stalls of crates and drums, lanterns — its doors on the gate street, the
 *    market street and an alley;
 *  - the market colonnade along the gate street's south side, awnings over
 *    its openings, shops behind;
 *  - south-west: the old courtyard, a sunlit square in the middle of the
 *    houses (a well on paving, a palm, an L wall, low walls, sandbags, crates
 *    and drums), passages into it from the colonnade, the south street and
 *    the track;
 *  - south: the raiders' mortar yard;
 *  - south-east: the tunnel, a dark covered passage under tall houses from
 *    the south street to the spawn square, lit by tired lanterns;
 *  - everywhere else, blocks of houses (builder/blocks.ts) with alleys and
 *    courtyards.
 */
import { building, cityBlock, colonnade, connectPockets, courtyards, mortarPit, rect, type BlockOpts, type MapBuilder, type Rect } from "../builder";

const RAIDERS = { team: 0 } as const;

const HOUSES: BlockOpts = {
  minLot: 3,
  maxLot: 40,
  alley: 0.45,
  alleyWidth: [2, 3],
  alleyFloor: "earth",
  courtyard: 0.55,
  courtyardMin: 9,
  yardFloor: "earth",
  walls: ["plaster", "sandstone", "sandstone"],
  tall: 0.6,
  domes: 0.16,
  vents: 0.35,
};

export function quarters(b: MapBuilder): void {
  bazaar(b);
  const blocks: readonly (readonly [Rect, number])[] = [
    [rect(126, 48, 4, 13), 701],
    [rect(146, 48, 6, 9), 710],
    [rect(160, 48, 7, 9), 702],
    [rect(167, 48, 19, 14), 703],
    [rect(126, 75, 20, 25), 704],
    [rect(146, 78, 6, 22), 711],
    [rect(126, 106, 26, 14), 705],
    [rect(152, 108, 8, 12), 706],
    [rect(167, 71, 5, 8), 707],
    [rect(160, 79, 26, 21), 708],
    [rect(160, 105, 26, 15), 709],
  ];
  const courts: Rect[] = [];
  for (const [r, salt] of blocks) {
    const out = cityBlock(b, r, HOUSES, b.rng(salt));
    courts.push(...out.courts);
    for (const a of out.alleys) if ((a.x1 - a.x0) * (a.y1 - a.y0) >= 12) b.waypoint(Math.floor((a.x0 + a.x1) / 2), Math.floor((a.y0 + a.y1) / 2));
  }
  b.ground(rect(130, 48, 2, 14), "earth");
  b.ground(rect(160, 100, 26, 5), "stone");
  marketRow(b);
  oldCourtyard(b);
  mortarYard(b);
  tunnel(b);
  // Courtyard houses last: their passages need the alleys, streets and yards round them.
  for (const y of courtyards(b, courts, HOUSES, b.rng(720))) b.waypoint(Math.floor((y.x0 + y.x1) / 2), Math.floor((y.y0 + y.y1) / 2));
  // A blind alley gets a covered way through the houses to the nearest street.
  connectPockets(b, 156, 67, { x0: 126, y0: 48, x1: 186, y1: 120 }, "stone");
  streetLamps(b);
}

function bazaar(b: MapBuilder): void {
  const r = rect(132, 48, 14, 13); // x 132–145, y 48–60
  building(b, r, {
    height: "wall",
    wall: "sandstone",
    hollow: "paving",
    doors: [
      { x: 134, y: 60, w: 3 },
      { x: 141, y: 60, w: 3 },
      { x: 145, y: 57, w: 2 },
      { x: 132, y: 53, w: 2 },
    ],
  });
  for (const x of [135, 138, 141]) {
    b.block(rect(x, 52, 1, 1), "wall", { wall: "sandstone", covered: true });
    b.block(rect(x, 56, 1, 1), "wall", { wall: "sandstone", covered: true });
  }
  // Stalls: crates against the walls, drums between them.
  for (const [x, y, w] of [[133, 49, 2], [138, 49, 1], [143, 49, 2], [138, 59, 1]] as const) b.block(rect(x, y, w, 1), "low", { wall: "crate" });
  for (const [x, y] of [[140.4, 49.6], [144.4, 51.5], [133.5, 58.5], [144.3, 59.4]] as const) b.prop("barrel", x, y);
  for (const [x, y] of [[136.5, 54], [141.5, 50.5], [141.5, 58], [143.5, 54]] as const) b.prop("lantern", x, y);
  b.entity("item", 139.5, 54.5, 0, { item: "scattergun" });
  // A MAC-10 left on a stall (CS: the raiders' SMG).
  b.entity("item", 136.5, 50.5, 0, { item: "mac10" });
  b.waypoint(136, 50).waypoint(140, 54).waypoint(143, 58).waypoint(131, 55);
}

/** A shaded colonnade along the gate street's south side, awnings over its openings. */
function marketRow(b: MapBuilder): void {
  colonnade(b, rect(128, 72, 18, 3), { floor: "paving", side: "n", every: 3, wall: "sandstone", first: 0 });
  for (let x = 129; x < 145; x++) if ((x - 128) % 3 !== 0) b.prop("awning", x + 0.5, 72.5);
  for (const x of [130, 136, 142]) b.prop("lantern", x, 73.5);
  b.waypoint(133, 73);
}

/** The old courtyard: Dust Yard's courtyard in miniature, in the heart of the south-west quarter. */
function oldCourtyard(b: MapBuilder): void {
  b.ground(rect(131, 79, 15, 14), "sand");
  // Passages in: from the colonnade, from the south street, from the track.
  b.ground(rect(137, 75, 2, 4), "earth");
  b.ground(rect(146, 85, 6, 2), "earth");
  b.ground(rect(135, 93, 2, 7), "earth");
  b.ground(rect(136, 83, 6, 5), "paving");
  b.prop("well", 139, 85.5);
  b.prop("palm", 136.8, 83.3, { scale: 1.1 }).prop("palm", 144.2, 91.1, { scale: 0.9 });
  // An L of wall, low walls, sandbags, crates and drums: cover all round the well.
  b.block(rect(133, 81, 4, 1), "wall");
  b.block(rect(133, 82, 1, 3), "wall");
  b.block(rect(141, 81, 3, 1), "low");
  b.block(rect(134, 89, 3, 1), "low", { wall: "sandbag" });
  b.block(rect(142, 88, 1, 2), "low", { wall: "crate" });
  b.block(rect(141, 88, 1, 1), "wall", { wall: "crate" });
  b.prop("barrel", 140.6, 90.6).prop("barrel", 141.4, 91.2).prop("barrel", 134.5, 86.2);
  b.prop("floodlight", 143.5, 80.5, { rot: (3 * Math.PI) / 4 });
  b.entity("item", 133.5, 91.5, 0, { item: "sg553" });
  b.waypoint(134, 84).waypoint(143, 86).waypoint(138, 91).waypoint(139, 80);
}

/** The raiders' mortar yard, walled in by houses, a passage from the track. */
function mortarYard(b: MapBuilder): void {
  b.ground(rect(132, 107, 11, 11), "earth");
  b.ground(rect(136, 105, 3, 2), "earth");
  mortarPit(b, 137, 112, "n", Math.PI, "earth", RAIDERS);
  b.prop("barrel", 132.6, 116.6).prop("barrel", 142.4, 107.6);
  // The mortar crew's PP-Bizon.
  b.entity("item", 134.5, 109.5, 0, { item: "bizon" });
  b.waypoint(137, 107);
}

/** The tunnel: a covered stone passage under tall houses from the south street to the spawn square. */
function tunnel(b: MapBuilder): void {
  const legs = [rect(160, 88, 16, 3), rect(173, 79, 3, 10)];
  for (const leg of legs) b.ground(leg, "stone", { covered: true });
  // Everything that walls it in is a tall house.
  for (const leg of legs) {
    b.each({ x0: leg.x0 - 1, y0: leg.y0 - 1, x1: leg.x1 + 1, y1: leg.y1 + 1 }, (x, y) => {
      if (b.isSolid(x, y) && x >= 160 && x <= 185) b.block(rect(x, y, 1, 1), "tall", { trim: true, wall: "sandstone" });
    });
  }
  for (const [x, y] of [[163.5, 88.2], [168.5, 90.8], [173.2, 86.5], [175.8, 81.5]] as const) b.prop("lantern", x, y, { scale: 0.8 });
  // A P90 for its close quarters.
  b.entity("item", 170.5, 89.5, 0, { item: "p90" });
  b.waypoint(166, 89).waypoint(174, 83);
}

/** Street lamps along the gate street's north side, their arms out over the asphalt. */
function streetLamps(b: MapBuilder): void {
  for (const x of [130.5, 141.5]) if (b.isOpen(Math.floor(x), 61)) b.prop("streetlight", x, 61.4, { rot: Math.PI / 2 });
}

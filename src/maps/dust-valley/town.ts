/**
 * The raiders' town (team 0), east: a 3 m sandstone wall with towers at its
 * west gate, where the highway becomes the gate street, and gates north (the
 * road from the village) and south-west (the track from the compound). The
 * gate street and the market street meet in the plaza — paving, a fountain
 * well, palms, two technicals parked at its edges — and the
 * east street runs on to the paved spawn square with its weapon racks and the
 * drone station. The quarters between the streets (town-quarters.ts): the
 * covered bazaar, the old courtyard, the tunnel to the spawn, the mortar yard
 * and dense blocks of houses with alleys and courtyards.
 */
import { TILE_FLAG } from "../../sim/map-types";
import { colonnade, rect, sandbagNest, wallRing, type MapBuilder } from "../builder";
import { DISTRICTS } from "./layout";
import { quarters } from "./town-quarters";

export const RAIDERS = { team: 0 } as const;

export function town(b: MapBuilder): void {
  const R = DISTRICTS.town; // x 124–187, y 46–122
  const wall = { x0: R.x0, y0: R.y0, x1: R.x1, y1: R.y1 - 1 }; // the ring: x 124–187, y 46–121
  // Clear the ground inside (the ridge's foot may reach in), keeping the streets the roads laid.
  b.paint({ x0: wall.x0 + 2, y0: wall.y0 + 2, x1: wall.x1 - 2, y1: wall.y1 - 2 }, "earth", (x, y) => b.floorAt(x, y) === "sand");
  b.each({ x0: wall.x0 + 2, y0: wall.y0 + 2, x1: wall.x1 - 2, y1: wall.y1 - 2 }, (x, y) => {
    if (b.isSolid(x, y)) b.ground(rect(x, y, 1, 1), "earth");
  });
  wallRing(b, wall, {
    height: "tall",
    wall: "sandstone",
    trim: true,
    thickness: 2,
    gates: [
      { side: "w", at: 62, width: 10 },
      { side: "w", at: 100, width: 6 },
      { side: "n", at: 152, width: 8 },
    ],
  });
  // The west gate's vault: the passage through the wall is roofed.
  b.cover(rect(124, 62, 2, 10));
  gates(b);
  plaza(b);
  spawnSquare(b);
  quarters(b);
}

/** Towers flanking the west gate, MG nests on the highway's verges outside it and on the road north. */
function gates(b: MapBuilder): void {
  b.block(rect(120, 57, 4, 4), "tall", { trim: true });
  b.block(rect(120, 73, 4, 4), "tall", { trim: true });
  b.prop("dome", 122, 59, { scale: 1.3 }).prop("dome", 122, 75, { scale: 1.3 });
  sandbagNest(b, 116, 56, "e", "mg", RAIDERS, Math.PI);
  sandbagNest(b, 116, 78, "e", "mg", RAIDERS, Math.PI);
  // A raider's Negev in the south nest (CS: the terrorists' machine gun).
  b.entity("item", 115.5, 79.5, 0, { item: "negev" });
  sandbagNest(b, 163, 42, "s", "mg", RAIDERS, -Math.PI / 2);
  // The south-west gate's posts.
  b.block(rect(122, 98, 2, 2), "tall", { trim: true });
  b.block(rect(122, 106, 2, 2), "tall", { trim: true });
  b.waypoint(118, 66).waypoint(114, 60).waypoint(119, 102).waypoint(156, 44);
}

/**
 * The plaza where the streets meet: limestone paving, white crossings where
 * the streets come in, the fountain court under palms, the domed sabil (a
 * public water kiosk), market stalls under striped awnings, two technicals
 * parked at its edges, lamps at its corners.
 */
function plaza(b: MapBuilder): void {
  b.ground(rect(146, 57, 21, 21), "paving");
  // Crossings: white stripes across the mouths of the gate street, the market street and the south street.
  for (let y = 62; y < 72; y += 2) b.flag(rect(144, y, 2, 1), TILE_FLAG.Paint);
  for (let x = 152; x < 160; x += 2) b.flag(rect(x, 55, 1, 2), TILE_FLAG.Paint);
  for (let x = 152; x < 160; x += 2) b.flag(rect(x, 78, 1, 2), TILE_FLAG.Paint);
  // The fountain court: stone setts round the well, a palm at each corner.
  b.ground(rect(161, 58, 5, 5), "stone");
  b.prop("well", 163.5, 60.5);
  b.prop("palm", 160.7, 57.9, { scale: 1.05 }).prop("palm", 160.8, 63.2, { scale: 0.95 }).prop("palm", 165.9, 63.4, { scale: 1.1 });
  // The sabil: a small domed kiosk on the south-west quadrant.
  b.block(rect(148, 73, 3, 3), "tall", { wall: "plaster", trim: true });
  b.prop("dome", 149.5, 74.5, { scale: 1.25 });
  // Market stalls along the south-east side: crates under striped awnings.
  b.ground(rect(160, 75, 6, 2), "paving", { covered: true });
  for (const x of [160, 161, 163, 164]) b.prop("awning", x + 0.5, 75.5);
  for (const x of [160, 163]) b.block(rect(x, 76, 1, 1), "low", { wall: "crate" });
  b.prop("barrel", 161.6, 76.5).prop("barrel", 164.6, 76.6);
  b.prop("lantern", 161, 76).prop("lantern", 164, 76);
  // Technicals parked at the plaza's edges.
  b.entity("pickup", 149, 60.5, 0, RAIDERS);
  b.entity("pickup", 163.5, 72.8, Math.PI, RAIDERS);
  b.prop("streetlight", 146.6, 77.4, { rot: -Math.PI / 4 });
  b.prop("streetlight", 166.4, 57.6, { rot: (3 * Math.PI) / 4 });
  b.prop("streetlight", 146.6, 57.4, { rot: Math.PI / 4 });
  b.waypoint(149, 66).waypoint(163, 67).waypoint(156, 58).waypoint(156, 76).waypoint(154, 72);
}

/** The spawn square at the east end, reached from the plaza by the east street. */
function spawnSquare(b: MapBuilder): void {
  b.ground(rect(166, 63, 6, 8), "stone");
  b.ground(rect(172, 62, 14, 17), "paving");
  // The armoury: a shaded portico along the town wall, the racks under it, lanterns.
  colonnade(b, rect(182, 64, 4, 13), { floor: "paving", side: "w", every: 3, wall: "sandstone" });
  // The raiders' rifle on the first rack (CS: the terrorists' AK).
  b.prop("rack", 185.4, 66.5, { rot: Math.PI, weapon: "ak47" });
  // (CS: the terrorists' auto-sniper and their own shotgun.)
  b.prop("rack", 185.4, 70.5, { rot: Math.PI, weapon: "g3sg1" });
  b.prop("rack", 185.4, 74.5, { rot: Math.PI, weapon: "sawedoff" });
  b.prop("lantern", 184, 68.5).prop("lantern", 184, 72.5);
  // An RPG-7 laid under the portico between the racks (Phase 5: the raiders' anti-tank weapon).
  b.entity("item", 183.6, 68.9, 0, { item: "rpg7" });
  b.block(rect(185, 64, 1, 1), "low", { wall: "crate" });
  b.block(rect(185, 76, 1, 1), "low", { wall: "crate" });
  for (const [x, y] of [[176, 66], [179, 68], [176, 70], [179, 72], [176, 74], [173, 70]] as const) b.spawn(0, x, y, Math.PI);
  b.entity("drone-station", 178.5, 63.5, Math.PI, RAIDERS);
  // Cover by the ways in: crate stacks in the north-west corner, a sandbag line beside the tunnel's mouth.
  b.block(rect(172, 62, 2, 1), "wall", { wall: "crate" });
  b.block(rect(172, 63, 1, 1), "low", { wall: "crate" });
  b.block(rect(176, 76, 4, 1), "low", { wall: "sandbag" });
  b.prop("barrel", 181.6, 77.4).prop("barrel", 182.4, 77.7).prop("barrel", 172.6, 76.8);
  b.prop("palm", 174.8, 62.9, { scale: 0.95 });
  b.waypoint(181, 64).waypoint(180, 76).waypoint(169, 67);
}

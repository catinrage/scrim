/**
 * The highway's two stops between the base and the town.
 *
 * The checkpoint (the task force's, just east of the base): a canopy over
 * the road between two guard booths, barriers either side of it narrowing
 * the highway to one 6 m lane, sandbag walls along the verges, an MG nest
 * looking east down the road, floodlights, a Humvee parked by the south
 * booth.
 *
 * The crossroads, where the road from the north road to the compound
 * crosses the highway: a roadside tea house with a shaded, awninged
 * forecourt on the north-east corner, a ruined house on the south-west
 * corner (cover for whoever holds the junction), a walled yard with a shed
 * on the south-east, a palm-shaded well on the north-west, lamps on poles.
 */
import { building, colonnade, rect, sandbagNest, type MapBuilder } from "../builder";

const TASK_FORCE = { team: 1 } as const;

export function checkpoint(b: MapBuilder): void {
  // The canopy: a covered strip across the road on four pillars off its verges.
  b.cover(rect(65, 61, 4, 12));
  b.ground(rect(65, 60, 4, 1), "concrete", { covered: true });
  b.ground(rect(65, 73, 4, 1), "concrete", { covered: true });
  for (const [x, y] of [[65, 60], [68, 60], [65, 73], [68, 73]] as const) b.block(rect(x, y, 1, 1), "wall", { wall: "concrete", covered: true });
  // Guard booths facing the lane.
  building(b, rect(61, 55, 5, 5), { height: "wall", wall: "concrete", hollow: "concrete", doors: [{ x: 63, y: 59, w: 2 }] });
  building(b, rect(69, 74, 5, 5), { height: "wall", wall: "concrete", hollow: "concrete", doors: [{ x: 70, y: 74, w: 2 }] });
  // Barriers: two-tile blocks on the road's outer strips, leaving the middle lane (y 64–69).
  for (const x of [58, 62, 70, 74]) {
    b.block(rect(x, 62, 2, 2), "low", { wall: "concrete" });
    b.block(rect(x, 70, 2, 2), "low", { wall: "concrete" });
  }
  // Sandbag walls along the verges, with gaps to walk through.
  b.block(rect(56, 59, 3, 1), "low", { wall: "sandbag" });
  b.block(rect(71, 59, 4, 1), "low", { wall: "sandbag" });
  b.block(rect(56, 74, 5, 1), "low", { wall: "sandbag" });
  sandbagNest(b, 76, 56, "w", "mg", TASK_FORCE, 0);
  // The nest's gunner left his M249 beside the mounted gun.
  b.entity("item", 75.5, 57.5, 0, { item: "m249" });
  b.prop("floodlight", 60.5, 60.5, { rot: Math.PI / 5 });
  b.prop("floodlight", 74.5, 73.5, { rot: (-4 * Math.PI) / 5 });
  for (const [x, y] of [[66.9, 57.4], [67.6, 58.1], [60.4, 77.6]] as const) b.prop("barrel", x, y);
  b.block(rect(58, 77, 2, 1), "low", { wall: "crate" });
  b.entity("humvee", 64.5, 77.5, 0, TASK_FORCE);
  b.waypoint(63, 57).waypoint(71, 76).waypoint(57, 65).waypoint(77, 69).waypoint(67, 62);
}

export function crossroads(b: MapBuilder): void {
  teaHouse(b);
  ruin(b);
  // South-east: a walled yard (low walls) with a shed and its gate on the north-south road.
  b.ring(rect(101, 73, 10, 7), "low");
  b.ground(rect(101, 75, 1, 3), "earth");
  b.paint(rect(102, 74, 8, 5), "earth");
  building(b, rect(105, 74, 5, 3), { height: "wall", wall: "sandstone" });
  b.prop("barrel", 102.6, 77.4).prop("barrel", 103.4, 77.6);
  // North-west: palms round a well at the corner.
  b.ground(rect(86, 54, 5, 5), "paving");
  b.prop("well", 88.5, 56.5);
  b.prop("palm", 86.6, 59.8, { scale: 1.05 }).prop("palm", 90.9, 53.8, { scale: 0.9 }).prop("palm", 84.8, 55.4);
  // Street lamps on two corners, their arms out over the junction.
  b.prop("streetlight", 90.6, 60.6, { rot: Math.PI / 4 });
  b.prop("streetlight", 100.4, 73.4, { rot: (-3 * Math.PI) / 4 });
  b.entity("car", 106.5, 61.2, Math.PI);
  b.entity("item", 82.5, 75.5, 0, { item: "xm1014" });
  // Under the checkpoint's canopy, a FAMAS left by the task force.
  b.entity("item", 66.5, 72.5, 0, { item: "famas" });
  b.waypoint(89, 58).waypoint(102, 58).waypoint(82, 76).waypoint(104, 71).waypoint(88, 66).waypoint(103, 66);
}

/** The tea house: a plastered room behind a colonnade whose awnings shade the forecourt. */
function teaHouse(b: MapBuilder): void {
  building(b, rect(101, 51, 10, 6), { height: "wall", wall: "plaster", hollow: "paving", doors: [{ x: 104, y: 56, w: 2 }, { x: 110, y: 53, w: 2 }] });
  colonnade(b, rect(101, 57, 10, 3), { floor: "paving", side: "s", every: 3, wall: "plaster" });
  for (const x of [102, 103, 105, 106, 108, 109]) b.prop("awning", x + 0.5, 59.5);
  b.prop("lantern", 104.5, 58.5).prop("lantern", 107.5, 58.5).prop("lantern", 105.5, 53.5);
  b.block(rect(102, 52, 2, 1), "low", { wall: "crate" });
  b.prop("barrel", 111.5, 58.4).prop("barrel", 111.7, 59.3);
  b.prop("palm", 112.4, 55.6, { scale: 1.1 });
}

/** A roofless ruin: broken sandstone walls, low where they have fallen, rubble inside; gaps two wide to climb through. */
function ruin(b: MapBuilder): void {
  const x = 79;
  const y = 73;
  b.ground(rect(x, y, 11, 7), "earth", { rubble: true });
  // North wall: standing, a fallen stretch, a gap, standing again.
  b.block(rect(x, y, 4, 1), "wall", { cracks: true });
  b.block(rect(x + 4, y, 2, 1), "low");
  b.block(rect(x + 8, y, 3, 1), "wall", { cracks: true });
  // West wall, standing but for its south end; east wall fallen low, then a gap.
  b.block(rect(x, y + 1, 1, 5), "wall", { cracks: true });
  b.block(rect(x + 10, y + 1, 1, 4), "low");
  // South wall: a low stretch, a gap, a standing piece at the corner.
  b.block(rect(x, y + 6, 4, 1), "low");
  b.block(rect(x + 6, y + 6, 5, 1), "wall", { cracks: true });
  b.block(rect(x + 10, y + 5, 1, 1), "wall", { cracks: true });
  // A fallen beam of stone inside.
  b.block(rect(x + 5, y + 3, 2, 1), "low");
}

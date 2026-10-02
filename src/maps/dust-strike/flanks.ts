/**
 * Dust Strike's flanks, east and west of the middle:
 *
 *  - **Outside Long**, the market: a square before Long's doors, the market
 *    hall in its middle (stalls under awnings along two of its sides), a
 *    pickup left by the south wall, crates before the doors. The attackers'
 *    street comes in at its west end, the side alley from the top of the
 *    middle north of the hall: two ways to the doors.
 *  - **Long**: fourteen tiles of open sand from the doors to A Long, a stack
 *    against its east wall, a palm and drums along its west.
 *  - **A Long**: the open ground under Site A's parapet — the ramp up
 *    through it to the west, the pit in the far corner, a stack left of the
 *    lane's mouth to cross to the ramp from.
 *  - **Outside the tunnels**: a yard off the north-west corner of the
 *    attackers', the stairs up into the upper hall in its north wall.
 *  - **The side alley**, from the top of the middle to the market's
 *    north-west corner: the second way to Long's doors.
 */
import { building, rect, type MapBuilder } from "../builder";
import { crates, lowWall, pallet, stall, track } from "./kit";

/** The market hall, in the middle of the square outside Long. */
export const MARKET_HALL = rect(63, 54, 9, 6);

export function long(b: MapBuilder): void {
  // The track worn up the lane from the doors to the ramp's foot, and off it to the pit's steps.
  track(b, [[77.5, 46], [79.5, 42], [79, 33], [76.5, 28], [73.5, 27]], 3.4, 30);
  track(b, [[81.5, 46], [79.5, 42]], 3.2, 34);
  track(b, [[79, 31], [82.5, 28.5]], 2.6, 36);
  // Long: a stack and a pallet against the east wall, a palm and drums along the west.
  crates(b, 82, 37, 2, 2);
  pallet(b, 81, 38);
  b.prop("palm", 75.5, 35.5, { scale: 1.0 });
  b.prop("barrel", 75.5, 41.4).prop("barrel", 75.6, 42.3).prop("barrel", 83.4, 44.5);
  b.waypoint(79, 35).waypoint(78, 40).waypoint(80, 44);
  // A Long: the stack left of the lane's mouth; drums under the parapet; a palm before the pit.
  crates(b, 73, 30, 2, 2);
  b.prop("barrel", 69.5, 21.5).prop("barrel", 70.4, 21.6).prop("barrel", 76.6, 22.4);
  b.prop("palm", 76.5, 29.4, { scale: 1.1 });
  b.waypoint(75, 26).waypoint(81, 29).waypoint(73, 22).waypoint(81, 23).waypoint(70, 26);
}

export function outsideLong(b: MapBuilder): void {
  // The market hall: whitewashed, a dome on it; stalls along its south and its east side.
  building(b, MARKET_HALL, { height: "tall", wall: "plaster", trim: true });
  b.prop("dome", 67.5, 56.5, { scale: 1.3 });
  stall(b, rect(64, 59, 7, 1), "paving", "s", [0, 6]);
  stall(b, rect(71, 55, 1, 3), "paving", "e", [0]);
  // Paving round the hall and before the doors: the square's worn slabs.
  b.paint(rect(62, 53, 11, 8), "paving", (x, y) => b.isOpen(x, y) && !b.isCovered(x, y));
  b.paint(rect(75, 49, 9, 4), "paving");
  // Before the doors: a low wall in the pier's line, a stack under the north wall.
  lowWall(b, 79, 51, 1, 2);
  crates(b, 72, 49, 2, 2);
  pallet(b, 74, 49);
  // What the market left: a pickup by the south wall, pallets, drums, palms.
  b.entity("pickup", 69.5, 64.4, 0);
  pallet(b, 57, 54, 1, 2);
  pallet(b, 82, 60, 2, 1);
  crates(b, 83, 61);
  b.prop("barrel", 58.4, 55.5).prop("barrel", 58.5, 56.4).prop("barrel", 74.4, 65.4).prop("barrel", 62.5, 65.4);
  b.prop("palm", 60.6, 53.5, { scale: 1.05 }).prop("palm", 82.4, 64.4, { scale: 0.95 }).prop("palm", 77.6, 57.4, { scale: 1.1 }).prop("palm", 58.4, 64.5, { scale: 0.9 });
  b.waypoint(60, 57).waypoint(67, 51).waypoint(67, 62).waypoint(78, 53).waypoint(80, 62).waypoint(75, 58);
}

export function outsideTunnels(b: MapBuilder): void {
  // A stall in the yard's west wall, a stack in the corner by the stairs, a pallet in the open.
  stall(b, rect(15, 53, 1, 4), "earth", "e", [3]);
  crates(b, 16, 51, 2, 1);
  pallet(b, 18, 51);
  pallet(b, 24, 54, 2, 1);
  track(b, [[21.5, 50.5], [22.5, 53], [27.5, 57]], 3.6, 40);
  b.prop("palm", 28.5, 51.6, { scale: 1.05 }).prop("palm", 16.6, 56.4, { scale: 0.9 });
  b.prop("barrel", 20.5, 56.4);
  b.waypoint(22, 54).waypoint(27, 55).waypoint(18, 55);
}

export function sideAlley(b: MapBuilder): void {
  pallet(b, 51, 52, 2, 1);
  b.prop("barrel", 46.5, 49.4).prop("barrel", 47.3, 49.6);
  b.waypoint(49, 50).waypoint(54, 51);
}

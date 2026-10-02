/**
 * Dust Strike's two ends and the streets between the defenders and their
 * sites:
 *
 *  - **The attackers' yard**, south: sand at the town's edge — stalls under
 *    awnings along its south wall, the well under palms, a pickup, crates.
 *    Three ways out: north into the middle, north-west past the tunnels'
 *    gate, east along the street to the market.
 *  - **The defenders' yard**, north: a paved square, a stall along its north
 *    wall, a pickup at its east end. Two ways out: south down the street to
 *    the cross street (east to A, west to B's doors, on south into their
 *    middle), west along the back alley to the yard under B's window.
 *  - **The cross street**: the defenders' road from one site to the other —
 *    stalls in its house fronts, nothing in its way.
 */
import { TILE_FLAG } from "../../sim/map-types";
import { rect, type MapBuilder } from "../builder";
import { crates, EAST, pallet, SOUTH, stall, track } from "./kit";
import { SIDE, SPAWNS } from "./layout";

export function attackersYard(b: MapBuilder): void {
  // Stalls in the south wall; a paved pad before them, trampled earth round the ways out.
  stall(b, rect(34, 74, 6, 1), "earth", "n", [0, 5]);
  stall(b, rect(42, 74, 4, 1), "earth", "n", [3]);
  b.paint(rect(33, 72, 13, 2), "earth");
  // Tracks worn from where they start to each way out: the neck into the middle, the tunnels' gate, the street east.
  track(b, [[38, 70], [39, 65], [39.5, 60]], 4.4, 10);
  track(b, [[38, 66], [31, 63], [28, 60]], 3.4, 14);
  track(b, [[39, 66], [45, 63.5], [49, 62.5]], 3.6, 18);
  // The well under its palms, in the south-east corner.
  b.ground(rect(45, 70, 3, 3), "paving", { cracks: true });
  b.prop("well", 46.5, 71.5);
  b.prop("palm", 48.3, 73.3, { scale: 1.1 }).prop("palm", 40.6, 73.3, { scale: 0.9 }).prop("palm", 26.6, 69.4, { scale: 1.0 }).prop("palm", 32.5, 60.6, { scale: 1.05 });
  // A pickup along the west side, crates against the west wall.
  b.entity("pickup", 29.5, 72, EAST);
  crates(b, 26, 66, 1, 2);
  pallet(b, 27, 67);
  b.prop("barrel", 48.4, 67.5).prop("barrel", 26.5, 64.5).prop("barrel", 33.4, 73.4);
  for (const [x, y] of SPAWNS.attackers.at) b.spawn(SIDE.attackers, x, y, SPAWNS.attackers.angle);
  b.waypoint(30, 62).waypoint(44, 62).waypoint(40, 71);
  // The street east to the market: a stall in its north side.
  stall(b, rect(51, 59, 4, 1), "earth", "s", [0]);
  b.prop("barrel", 56.4, 65.5);
  b.waypoint(53, 62);
}

export function defendersYard(b: MapBuilder): void {
  // A stall along the north wall; a pickup at the east end, its nose to the south.
  stall(b, rect(38, 4, 8, 1), "paving", "s", [0, 7]);
  b.entity("pickup", 49.6, 8.7, SOUTH);
  b.prop("palm", 35.5, 5.5, { scale: 1.1 }).prop("palm", 35.5, 13.5, { scale: 0.95 }).prop("palm", 50.4, 12.7, { scale: 1.0 });
  b.prop("barrel", 37.4, 13.5).prop("barrel", 46.6, 5.4);
  for (const [x, y] of SPAWNS.defenders.at) b.spawn(SIDE.defenders, x, y, SPAWNS.defenders.angle);
  b.waypoint(40, 8).waypoint(45, 11);
  // The back alley and the yard under B's window: a pallet, drums, a stack in the yard's corner, a palm.
  pallet(b, 28, 7, 2, 1);
  b.prop("barrel", 31.5, 10.5).prop("barrel", 24.5, 7.4);
  crates(b, 13, 12, 1, 2);
  pallet(b, 14, 13);
  b.flag(rect(13, 6, 5, 3), TILE_FLAG.Rubble);
  b.prop("palm", 22.4, 6.6, { scale: 1.05 }).prop("palm", 13.6, 6.6, { scale: 0.9 });
  b.prop("barrel", 23.4, 12.5);
  b.waypoint(30, 8).waypoint(18, 9).waypoint(18, 12);
}

export function streets(b: MapBuilder): void {
  // Stalls in the cross street's house fronts, north and south; drums at its corners.
  stall(b, rect(28, 20, 5, 1), "stone", "s", [0]);
  stall(b, rect(36, 20, 5, 1), "stone", "s", [4]);
  stall(b, rect(29, 26, 4, 1), "stone", "n", [3]);
  b.prop("barrel", 48.5, 14.5).prop("barrel", 42.5, 21.5).prop("barrel", 49.5, 25.4).prop("barrel", 26.6, 25.5);
  b.prop("palm", 48.4, 20.4, { scale: 0.95 });
  b.waypoint(45, 17).waypoint(33, 23).waypoint(41, 23).waypoint(47, 23).waypoint(27, 23);
}

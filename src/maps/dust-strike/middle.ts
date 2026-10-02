/**
 * Dust Strike's middle and its tunnels:
 *
 *  - **Mid**: a straight paved lane from the attackers' yard to the middle's
 *    doors — twenty tiles, the longest look north to south on the map: from
 *    beside its crates a rifle sees through the doors into the defenders'
 *    middle, and a scope on up to the cross street, where whoever goes from
 *    one site to the other must cross. The short way's stairs leave it to
 *    the east, the lower tunnels come in from the west, a stride apart so
 *    neither looks down the other.
 *  - **The defenders' middle**, behind the doors: sandbags in the doors'
 *    line, a stack to one side of it.
 *  - **The catwalk**: boards, up the stairs and round a corner to Site A's
 *    south-west — a pallet half way along it, the only cover on the walk.
 *  - **The tunnels**: the upper hall, a dark room of pillars between the
 *    stairs up from outside and the mouth into B, four tired lamps hung by
 *    its pillars so the pillars throw long shadows across it; the lower way,
 *    three steps down and east to the middle, one lamp.
 */
import { rect, type MapBuilder } from "../builder";
import { crates, pallet, sandbags } from "./kit";
import { AREAS } from "./layout";

/** The upper hall's pillars (tiles): three rows of three — less the one where the stairs and the lower way come in —, an aisle three or four wide between any two. */
const PILLARS: readonly (readonly [number, number])[] = [[12, 34], [17, 34], [22, 34], [12, 38], [17, 38], [22, 38], [12, 42], [17, 42]];

/** A tired lamp under the tunnels' roof (old: it dips and stutters, and reaches less far). */
const tired = (b: MapBuilder, x: number, y: number): void => void b.prop("lantern", x, y, { scale: 0.8 });

export function middle(b: MapBuilder): void {
  // Cover down the lane, each piece a stride off the last one's line: a stack at the top, one below the side alley's
  // mouth, the crates in the doors' line — so the look through the doors is had by leaning out from the crates, and
  // nothing fired through the doors carries on into the attackers' yard, which the lane opens straight out of.
  // (A carriageway of setts down its middle, from the yard to the doors and on: the street the doors stand in.)
  b.paint(rect(38, 37, 3, 20), "stone");
  crates(b, 41, 54, 2, 2);
  crates(b, 36, 51, 2, 2);
  crates(b, 38, 47, 3, 2);
  b.prop("barrel", 42.4, 44.5).prop("barrel", 36.5, 56.4);
  b.prop("palm", 36.4, 39.6, { scale: 0.95 });
  b.waypoint(39, 54).waypoint(40, 50).waypoint(37, 45).waypoint(39, 40);
  // Behind the doors.
  sandbags(b, 38, 31, 3, 1);
  crates(b, 43, 32, 2, 2);
  b.prop("barrel", 35.5, 27.5).prop("barrel", 35.6, 34.4);
  b.waypoint(37, 29).waypoint(41, 34).waypoint(41, 28);
  // The catwalk.
  pallet(b, 49, 36);
  b.prop("barrel", 46.5, 40.4);
  b.waypoint(44, 41).waypoint(50, 41).waypoint(50, 34);
}

export function tunnels(b: MapBuilder): void {
  for (const [x, y] of PILLARS) b.block({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, "wall", { wall: "sandstone", covered: true });
  // What was left down here: a stack in the far corner, pallets under the north wall, drums.
  crates(b, 10, 44, 1, 2, true);
  pallet(b, 11, 45, 1, 1, true);
  pallet(b, 12, 31, 2, 1, true);
  crates(b, 23, 36, 2, 1, true);
  pallet(b, 15, 38, 2, 1, true);
  b.prop("barrel", 24.4, 31.6).prop("barrel", 23.6, 31.5).prop("barrel", 10.5, 31.6);
  // Tired lamps: one inside the mouth, three by the pillars, one over the stairs, one in the lower way.
  tired(b, 18.5, 32.5);
  tired(b, 13.5, 37.5);
  tired(b, 20.5, 40.5);
  tired(b, 14.5, 43.5);
  tired(b, 22, 48);
  tired(b, 31.5, 44.5);
  const h = AREAS.upperTunnels;
  b.waypoint(h.x0 + 4, h.y0 + 2).waypoint(15, 40).waypoint(20, 36).waypoint(22, 44).waypoint(21, 48).waypoint(30, 44);
}

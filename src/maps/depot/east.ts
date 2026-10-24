/**
 * The Depot's east yard as tiles, props and fixtures (its plan: east-plan.ts). The ground — the back strip's earth, the
 * counting house's paved front, the drive from the east gate, the fuel canopy's concrete —; the buildings:
 *
 *  - **The garage**: corrugated steel round a concrete floor, two roller doorways in its south wall; two box trucks in
 *    their bays, a workbench along the north wall, a parts rack; in its north-east corner the store, behind a locked
 *    door; a door west onto the passage by the office, a locked one north onto the back strip.
 *  - **The counting house**: plaster. A lobby behind the front door, its counter; the guard room north of it; a door
 *    from each to the rooms east — from the guard room into the corridor along the north wall (the back door and the
 *    side door at its ends), from the lobby into the counting room —; the counting room and, behind a steel door off
 *    the corridor, the vault, its deposit boxes along the west wall. A window each in the lobby and the counting room.
 *  - **The booth** by the east gate, open toward it.
 *
 * Cover in the yard: the fuel canopy's pumps, two trailers and a container in the truck park, containers along the
 * south and east walls, skips on the back strip. Lamps, each on a circuit with its switch (fixtures.ts has the west
 * half's table): the east gate's floodlight and the booth's lamp (east-gate, switch in the booth); the truck park's lamp
 * post (park, on the booth's back wall); the canopy's lamp (fuel, on the garage's front); the garage's two (garage, by
 * its west door); the counting house's lobby and corridor and the bulkhead over its back door (bank, by the front door);
 * the counting room's (counting); the vault's (vault). The fuse box on the warehouse's back wall cuts these too.
 */
import { building, partition, rect, type MapBuilder } from "../builder";
import { TILE_FLAG } from "../../sim/map-types";
import { BLOCKS, DEPOT_SPOTS, DOORS, ROOMS, type Circuit } from "./layout";

const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;
const EAST = 0;
/** How far off a wall's face a bulkhead is placed (m). */
const WALL_FACE = 0.02;

/** The east yard's surfaces. */
export function eastSurfaces(b: MapBuilder): void {
  b.ground(BLOCKS.eastBack, "earth");
  b.ground(BLOCKS.eastStrip, "earth");
  for (const [x, w] of [[71, 4], [92, 3], [113, 5]] as const) b.flag(rect(x, BLOCKS.eastBack.y0, w, BLOCKS.eastBack.y1 - BLOCKS.eastBack.y0), TILE_FLAG.Rubble);
  b.ground(BLOCKS.bankFront, "paving");
  b.flag(rect(110, 23, 6, 3), TILE_FLAG.Cracks);
  b.ground(BLOCKS.eastDrive, "asphalt");
  b.flag(rect(105, 27, 2, 13), TILE_FLAG.Lane);
  // The garage's apron, out of its roller doors.
  b.ground(rect(68, 25, 17, 3), "concrete");
  b.flag(rect(74, 25, 6, 3), TILE_FLAG.Cracks);
  b.ground(BLOCKS.canopy, "concrete", { covered: true });
}

export function garage(b: MapBuilder): void {
  const R = BLOCKS.garage;
  building(b, R, { height: "tall", wall: "metal", hollow: "concrete", doors: [{ x: 70, y: R.y1 - 1, w: 4 }, { x: 80, y: R.y1 - 1, w: 3 }] });
  const truck = (x: number, y: number): void => void b.block(rect(x, y, 3, 7), "tall", { wall: "metal", covered: true });
  truck(69, 12);
  truck(76, 14);
  // The workbench along the north wall, a parts rack, the store's walls (its door: fixtures.ts).
  b.block(rect(72, 10, 4, 1), "low", { wall: "crate", covered: true });
  b.block(rect(83, 19, 2, 2), "wall", { wall: "crate", covered: true });
  partition(b, 82, 10, 82, 15, { height: "wall", wall: "metal", floor: "concrete" });
  partition(b, 83, 15, 86, 15, { height: "wall", wall: "metal", floor: "concrete" });
  b.block(rect(86, 10, 1, 1), "wall", { wall: "crate", covered: true });
  b.prop("barrel", 67.6, 21.5).prop("barrel", 68.3, 22.4).prop("barrel", 85.5, 22.5);
}

export function bank(b: MapBuilder): void {
  const R = BLOCKS.bank;
  building(b, R, { height: "tall", wall: "plaster", trim: true, hollow: "paving" });
  const wall = { height: "wall", wall: "plaster", floor: "paving" } as const;
  partition(b, 103, 10, 103, 21, wall);
  partition(b, 96, 15, 102, 15, wall);
  partition(b, 104, 12, 118, 12, wall);
  partition(b, 111, 13, 111, 21, wall);
  b.ground(ROOMS.counting, "planks", { covered: true });
  b.ground(ROOMS.vault, "concrete", { covered: true });
  // Windows onto the front: sills to look over.
  b.block(rect(101, R.y1 - 1, 1, 1), "low", { wall: "plaster", covered: true });
  b.block(rect(106, R.y1 - 1, 2, 1), "low", { wall: "plaster", covered: true });
  // The lobby's counter; the guard room's table; the counting room's desks and its cash counter; the vault's boxes.
  b.block(rect(98, 18, 2, 1), "low", { wall: "crate", covered: true });
  b.block(rect(99, 12, 2, 1), "low", { wall: "crate", covered: true });
  b.block(rect(106, 15, 2, 1), "low", { wall: "crate", covered: true });
  b.block(rect(107, 18, 2, 1), "low", { wall: "crate", covered: true });
  b.block(rect(110, 20, 1, 2), "wall", { wall: "crate", covered: true });
  b.block(rect(112, 16, 1, 3), "wall", { wall: "crate", covered: true });
  // The porch over the back door.
  b.ground(rect(109, R.y0 - 1, 3, 1), "paving", { covered: true });
}

export function booth(b: MapBuilder): void {
  const R = BLOCKS.booth;
  b.ground(R, "planks", { covered: true });
  b.block(rect(R.x0, R.y0, R.x1 - R.x0, 1), "wall", { wall: "concrete" });
  b.block(rect(R.x1 - 1, R.y0, 1, R.y1 - R.y0), "wall", { wall: "concrete" });
  b.block(rect(111, R.y0, 1, 1), "low", { wall: "concrete", covered: true });
}

/** Cover in the east yard. */
export function eastCover(b: MapBuilder): void {
  const container = (x: number, y: number, w: number, h: number, stacked = false): void => void b.block(rect(x, y, w, h), stacked ? "tall" : "wall", { wall: "metal" });
  const crates = (x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "wall", { wall: "crate" });
  const pallet = (x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "low", { wall: "crate" });
  // The canopy's pumps.
  b.block(rect(67, 31, 1, 2), "low", { wall: "metal", covered: true });
  b.block(rect(71, 31, 1, 2), "low", { wall: "metal", covered: true });
  // The truck park: two trailers, a container; crates by the counting house's corner.
  container(80, 28, 2, 8, true);
  container(85, 28, 2, 8);
  container(90, 33, 5, 2);
  crates(93, 27);
  pallet(94, 27);
  pallet(93, 28);
  // Along the south wall and the east wall.
  container(113, 29, 5, 2);
  container(116, 34, 2, 4);
  container(96, 35, 4, 2, true);
  crates(77, 37, 2, 1);
  pallet(79, 37);
  // The east back strip: skips.
  container(88, 5, 2, 1);
  container(103, 5, 2, 1);
  crates(117, 5);
  pallet(118, 5);
  b.prop("barrel", 62.5, 26.5).prop("barrel", 74.6, 35.6).prop("barrel", 91.4, 29.6).prop("barrel", 121.5, 25.5).prop("barrel", 82.5, 7.5);
  b.prop("palm", 62.2, 34.5, { scale: 0.95 }).prop("palm", 101.8, 29.5, { scale: 1.0 }).prop("palm", 121.6, 20.5, { scale: 0.9 });
}

const lantern = (b: MapBuilder, x: number, y: number, circuit: Circuit, scale = 1): void => void b.prop("lantern", x, y, { circuit, scale });
const lightSwitch = (b: MapBuilder, x: number, y: number, angle: number, circuit: Circuit): void => void b.entity("switch", x, y, angle, { circuit });

const bulkhead = (b: MapBuilder, x: number, y: number, out: number, circuit: Circuit): void => void b.prop("bulkhead", x, y, { rot: out, circuit });

export function eastLamps(b: MapBuilder): void {
  b.prop("floodlight", 103.5, 37.5, { rot: 0.17, circuit: "east-gate" });
  lantern(b, 111.4, 38.1, "east-gate", 1.2);
  b.prop("streetlight", 96.5, 31.1, { rot: NORTH, scale: 0.8, circuit: "park" });
  lantern(b, 69.5, 31.5, "fuel", 1.3);
  lantern(b, 73.5, 16.2, "garage", 1.2);
  lantern(b, 84.5, 12.2, "garage");
  lantern(b, 99.5, 17.2, "bank");
  lantern(b, 111.5, 11, "bank", 1.35);
  bulkhead(b, DOORS.bankBack.tx + 1.5, BLOCKS.bank.y0 - WALL_FACE, NORTH, "bank");
  lantern(b, 107.5, 17, "counting");
  lantern(b, 116.2, 14.2, "vault");
}

export function eastSwitches(b: MapBuilder): void {
  lightSwitch(b, 112.6, 38.5, WEST, "east-gate");
  lightSwitch(b, 114.4, 38.5, EAST, "park");
  lightSwitch(b, 76.5, 25.4, SOUTH, "fuel");
  lightSwitch(b, 67.4, 16.5, EAST, "garage");
  lightSwitch(b, 97.5, 21.6, NORTH, "bank");
  lightSwitch(b, 105.5, 13.4, SOUTH, "counting");
  lightSwitch(b, 112.4, 14.5, EAST, "vault");
}

/** The third way out, at the street's east end. */
export function eastObjectives(b: MapBuilder): void {
  const s = DEPOT_SPOTS.streetEast;
  b.entity("extraction", s.x, s.y, 0, { radius: s.radius });
}

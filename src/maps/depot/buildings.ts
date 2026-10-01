/**
 * The Depot's buildings (tiles only: what hangs in them and on them is
 * fixtures.ts). Outer walls are tall, so the yard's lamps do not shine over
 * them into the rooms; partitions inside are wall height, enough to stop a
 * lantern's light.
 *
 *  - **The warehouse**: corrugated steel round a concrete floor; four rows of
 *    shelving (crate stacks, wall high) with a cross aisle through their
 *    middle; the dock's doorway in its south wall, three wide; a door west
 *    onto the fence's strip and one east under the walkway.
 *  - **The walkway**: a tin canopy from that door to the office's west door.
 *  - **The office**: plaster. A lobby behind the front door; from it, through
 *    a door, the corridor along the north wall with the back door in it;
 *    south of the corridor two offices — a door between them, a window each
 *    onto the forecourt (a sill to look over: sight and light pass, a body
 *    does not) — and, at the far end, the safe's room. Paving in the lobby
 *    and the corridor, boards in the offices, concrete under the safe.
 *  - **The guard hut**: a booth by the gate, open toward it.
 */
import { building, partition, rect, type MapBuilder } from "../builder";
import { BLOCKS, DOORS, ROOMS, type DoorName } from "./layout";

/** Shelving: its rows' columns, and the two runs of each (the cross aisle between them). */
const SHELVES = { columns: [11, 15, 19, 23], runs: [[12, 3], [17, 3]] } as const;

export function warehouse(b: MapBuilder): void {
  const R = BLOCKS.warehouse;
  building(b, R, { height: "tall", wall: "metal", hollow: "concrete", doors: [{ x: 16, y: R.y1 - 1, w: 3 }] });
  for (const x of SHELVES.columns) for (const [y, len] of SHELVES.runs) b.block(rect(x, y, 1, len), "wall", { wall: "crate", covered: true });
  // The loading floor inside the dock door: pallets waiting, a stack by the east wall, drums.
  b.block(rect(8, 21, 2, 2), "low", { wall: "crate", covered: true });
  b.block(rect(22, 20, 1, 1), "low", { wall: "crate", covered: true });
  b.block(rect(25, 21, 2, 2), "wall", { wall: "crate", covered: true });
  // The north aisle's west end: stock nobody has shelved.
  b.block(rect(8, 10, 2, 1), "wall", { wall: "crate", covered: true });
  b.block(rect(10, 10, 1, 1), "low", { wall: "crate", covered: true });
  b.prop("barrel", 20.5, 22.3).prop("barrel", 21.3, 22.5).prop("barrel", 13.5, 21.6);
  // The canopy to the office.
  b.ground(BLOCKS.walkway, "concrete", { covered: true });
}

export function office(b: MapBuilder): void {
  const R = BLOCKS.office;
  building(b, R, { height: "tall", wall: "plaster", trim: true, hollow: "paving" });
  const wall = { height: "wall", wall: "plaster", floor: "paving" } as const;
  // The lobby's east wall, the corridor's south wall, the walls between the rooms (their doors: fixtures.ts).
  partition(b, 40, 10, 40, 16, wall);
  partition(b, 41, 12, 58, 12, wall);
  partition(b, 47, 13, 47, 16, wall);
  partition(b, 53, 13, 53, 16, wall);
  b.ground(ROOMS.officeA, "planks", { covered: true });
  b.ground(ROOMS.officeB, "planks", { covered: true });
  b.ground(ROOMS.safeRoom, "concrete", { covered: true });
  // Windows onto the forecourt: sills to look over. The first office's lamp hangs by its window: whoever stands
  // outside it stands in its light.
  b.block(rect(43, R.y1 - 1, 2, 1), "low", { wall: "plaster", covered: true });
  b.block(rect(50, R.y1 - 1, 1, 1), "low", { wall: "plaster", covered: true });
  // The lobby's desk, against the corridor's wall; a desk and a cabinet in the first office; the second is a store.
  b.block(rect(39, 13, 1, 2), "low", { wall: "crate", covered: true });
  b.block(rect(41, 13, 2, 1), "low", { wall: "crate", covered: true });
  b.block(rect(46, 13, 1, 1), "wall", { wall: "crate", covered: true });
  b.block(rect(48, 16, 2, 1), "wall", { wall: "crate", covered: true });
  b.block(rect(52, 13, 1, 1), "low", { wall: "crate", covered: true });
  // The safe's room: a cabinet beside its door, a strongbox crate in one corner, a bench along the south wall.
  b.block(rect(54, 13, 1, 1), "wall", { wall: "crate", covered: true });
  b.block(rect(54, 16, 1, 1), "low", { wall: "crate", covered: true });
  b.block(rect(57, 16, 2, 1), "low", { wall: "crate", covered: true });
  // The porch over the back door.
  b.ground(rect(43, R.y0 - 1, 3, 1), "paving", { covered: true });
}

export function hut(b: MapBuilder): void {
  const R = BLOCKS.hut;
  // Boards under a roof; walls north and east, the perimeter behind; open to the west, toward the gate.
  b.ground(R, "planks", { covered: true });
  b.block(rect(R.x0, R.y0, R.x1 - R.x0, 1), "wall", { wall: "concrete" });
  b.block(rect(R.x1 - 1, R.y0, 1, R.y1 - R.y0), "wall", { wall: "concrete" });
  // A sill in its north wall: the booth's light falls into the yard.
  b.block(rect(38, R.y0, 1, 1), "low", { wall: "concrete", covered: true });
}

/** The doorways: each door's tile is floor (the door makes it wall while it is shut), roofed like the room it leads to. */
export function doorways(b: MapBuilder): void {
  for (const name of Object.keys(DOORS) as DoorName[]) {
    const d = DOORS[name];
    const outdoors = name === "backGate";
    const floor = name === "warehouseWest" || name === "warehouseEast" ? "concrete" : outdoors ? "gravel" : "paving";
    b.ground(rect(d.tx, d.ty, 1, 1), floor, { covered: !outdoors });
  }
}

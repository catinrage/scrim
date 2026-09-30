/**
 * The walled compound, south of the crossroads: a rich man's villa behind a
 * 3 m plastered wall. The road from the crossroads ends at its north gate
 * (stone gate posts) and runs on as a paved drive to a forecourt; small
 * gates open west onto the track from the base and east onto the track from
 * the town. Inside: the villa — a hall and rooms behind a pillared portico,
 * a domed tower at either end — a walled garden of palms in rows round a
 * well, a garage with a car in it, the servants' quarters, and palms along
 * the back wall.
 */
import { building, colonnade, partition, rect, wallRing, type MapBuilder } from "../builder";
import { DISTRICTS } from "./layout";

export function compound(b: MapBuilder): void {
  const R = DISTRICTS.compound; // x 78–116, y 86–118
  b.ground({ x0: R.x0 + 1, y0: R.y0 + 1, x1: R.x1 - 1, y1: R.y1 - 1 }, "earth");
  // Keep the drive the roads laid (paved, x 93–98 from the gate to the forecourt).
  b.ground(rect(93, 86, 6, 15), "paving");
  wallRing(b, R, {
    height: "tall",
    wall: "plaster",
    trim: true,
    gates: [
      { side: "n", at: 93, width: 6, floor: "paving" },
      { side: "w", at: 108, width: 4, floor: "earth" },
      { side: "e", at: 100, width: 5, floor: "earth" },
    ],
  });
  b.block(rect(91, 85, 2, 2), "tall", { trim: true });
  b.block(rect(99, 85, 2, 2), "tall", { trim: true });
  // The north gate is a vaulted passage through the wall, a lantern hung in it.
  b.cover(rect(93, 86, 6, 1));
  b.prop("lantern", 96, 86.5);
  forecourt(b);
  villa(b);
  garden(b);
  outbuildings(b);
  b.entity("item", 96.5, 108.5, 0, { item: "ssg08" });
  b.entity("item", 90.5, 94.5, 0, { item: "aug" });
  for (const [x, y] of [[96, 90], [90, 95], [103, 95], [96, 108], [89, 108], [103, 108], [84, 92], [82, 101], [110, 92], [112, 104], [96, 116], [85, 116], [108, 116]] as const) b.waypoint(x, y);
}

function forecourt(b: MapBuilder): void {
  b.ground(rect(88, 93, 16, 8), "paving");
  // The prize in the middle of the map: the villa's M134 on its forecourt, whoever gets there first.
  b.entity("item", 96.5, 97.5, 0, { item: "m134" });
  b.prop("palm", 91.5, 94.5, { scale: 1.1 }).prop("palm", 100.5, 94.5, { scale: 1.05 });
  b.prop("palm", 89.5, 99.8, { scale: 0.9 }).prop("palm", 102.6, 99.6, { scale: 0.95 });
}

/** The villa: portico, hall, side rooms, domed corner towers. */
function villa(b: MapBuilder): void {
  // The portico on the forecourt: a covered walk on pillars.
  colonnade(b, rect(89, 101, 15, 3), { floor: "paving", side: "n", every: 4, wall: "plaster", first: 1 });
  for (const x of [89.5, 101.5]) b.prop("lantern", x, 102.5);
  b.prop("lantern", 96, 102.5);
  // The house: a hollow plastered shell, rooms either side of the hall.
  building(b, rect(87, 104, 19, 11), { height: "tall", wall: "plaster", hollow: "paving", doors: [{ x: 95, y: 104, w: 3 }, { x: 87, y: 108, w: 2 }, { x: 105, y: 108, w: 2 }, { x: 95, y: 114, w: 2 }] });
  partition(b, 92, 105, 92, 113, { height: "tall", wall: "plaster", floor: "paving", doors: [{ x: 92, y: 107, w: 2 }, { x: 92, y: 111, w: 2 }] });
  partition(b, 100, 105, 100, 113, { height: "tall", wall: "plaster", floor: "paving", doors: [{ x: 100, y: 107, w: 2 }, { x: 100, y: 111, w: 2 }] });
  partition(b, 88, 110, 91, 110, { height: "wall", wall: "plaster", floor: "paving" });
  b.ground(rect(89, 110, 2, 1), "paving", { covered: true });
  b.prop("lantern", 96, 109).prop("lantern", 89.5, 106.5).prop("lantern", 103.5, 106.5);
  b.block(rect(103, 105, 2, 1), "low", { wall: "crate" });
  // An MP5-SD in the east room: a quiet gun for a quiet house.
  b.entity("item", 102.5, 112.5, 0, { item: "mp5sd" });
  // Domed towers at the corners of the front.
  b.block(rect(84, 102, 4, 4), "tall", { wall: "plaster", trim: true });
  b.block(rect(105, 102, 4, 4), "tall", { wall: "plaster", trim: true });
  b.prop("dome", 86, 104, { scale: 1.6 }).prop("dome", 107, 104, { scale: 1.6 });
}

/** The west garden: palms in rows on earth beds, paved paths in a cross, the well at the crossing. */
function garden(b: MapBuilder): void {
  b.ground(rect(79, 87, 9, 14), "earth");
  b.ground(rect(82, 87, 2, 14), "paving");
  b.ground(rect(79, 93, 9, 2), "paving");
  b.ground(rect(81, 92, 4, 4), "paving");
  b.prop("well", 83, 94);
  for (const [x, y] of [[80.2, 88.3], [85.7, 88.2], [80.1, 91.1], [86.1, 91], [80.3, 97.6], [85.8, 97.3], [80.2, 100.4], [86, 100.2]] as const) b.prop("palm", x, y, { scale: 0.9 + ((x * 7 + y) % 3) * 0.08 });
  // Palms along the back wall.
  for (const x of [81.5, 87.5, 105.5, 111.5]) b.prop("palm", x, 116.3, { scale: 0.95 });
}

function outbuildings(b: MapBuilder): void {
  // The garage: open to the forecourt, a car inside.
  building(b, rect(105, 87, 11, 7), { height: "wall", wall: "plaster", hollow: "paving", doors: [{ x: 105, y: 88, w: 5 }] });
  b.entity("car", 110.5, 90.5, Math.PI);
  b.prop("lantern", 112.5, 90.5);
  // The servants' quarters by the east gate.
  building(b, rect(108, 106, 8, 6), { height: "wall", wall: "sandstone", hollow: "earth", doors: [{ x: 110, y: 106, w: 2 }] });
  b.prop("barrel", 106.5, 99.2).prop("barrel", 107.3, 99.8);
  b.block(rect(112, 96, 2, 1), "low", { wall: "crate" });
}

/**
 * The task force's forward operating base (team 1), west of the valley: a
 * ring of wall-high sandbag bastions (HESCO) with gates east onto the
 * highway, north onto the north road and south onto the desert track;
 * watchtowers on the far corners, and on the near ones MG bastions whose
 * walls drop to low sandbags so the guns fire over them. Inside, round the
 * crossing of its two roads:
 *  - north-west: the motor pool — a metal vehicle bay (two Humvees and a
 *    pickup) opening onto a paved apron where the tanks stand;
 *  - north-east: a container yard, the command post and a supply dump;
 *  - south-west: the barracks, the paved spawn square with its weapon racks,
 *    and two mortar pits;
 *  - south-east: the helipad with its H, floodlit, the drone station by the
 *    ops hut.
 */
import { building, helipad, mortarPit, parkingBay, rect, sandbagNest, wallRing, type MapBuilder } from "../builder";
import { DISTRICTS } from "./layout";

const TEAM = { team: 1 } as const;

export function base(b: MapBuilder): void {
  const R = DISTRICTS.base;
  // Gravel inside (the roads keep their own surface).
  b.paint(R, "gravel", (x, y) => b.floorAt(x, y) === "sand" || b.floorAt(x, y) === "earth");
  wallRing(b, R, {
    height: "wall",
    wall: "sandbag",
    gates: [
      { side: "e", at: 62, width: 10 },
      { side: "n", at: 24, width: 8 },
      { side: "s", at: 24, width: 8 },
    ],
  });
  towersAndBastions(b);
  motorPool(b);
  commandYard(b);
  spawnYard(b);
  helipadYard(b);
}

function towersAndBastions(b: MapBuilder): void {
  // Watchtowers on the far corners: tall steel boxes (the north-west one stands in the vehicle bay's corner).
  b.block(rect(6, 94, 3, 3), "tall", { wall: "metal" });
  // MG bastions on the corners toward the valley: the wall drops to low sandbags, a nest behind it.
  b.block(rect(44, 38, 9, 1), "low", { wall: "sandbag" });
  b.block(rect(52, 38, 1, 9), "low", { wall: "sandbag" });
  b.block(rect(44, 96, 9, 1), "low", { wall: "sandbag" });
  b.block(rect(52, 88, 1, 9), "low", { wall: "sandbag" });
  sandbagNest(b, 47, 43, "w", "mg", TEAM, -Math.PI / 4);
  sandbagNest(b, 47, 91, "w", "mg", TEAM, Math.PI / 4);
  // Nests on the road shoulders outside the north and south gates, watching the roads in.
  sandbagNest(b, 35, 33, "s", "mg", TEAM, -Math.PI / 2);
  sandbagNest(b, 35, 101, "n", "mg", TEAM, Math.PI / 2);
  b.waypoint(50, 41).waypoint(50, 93);
}

function motorPool(b: MapBuilder): void {
  // The vehicle bay: a metal shed backing onto the north-west corner, open to the apron between two pillars.
  building(b, rect(6, 38, 18, 11), { height: "wall", wall: "metal", hollow: "concrete", doors: [{ x: 7, y: 48, w: 5 }, { x: 13, y: 48, w: 5 }, { x: 19, y: 48, w: 4 }] });
  b.block(rect(6, 38, 3, 3), "tall", { wall: "metal" });
  b.entity("humvee", 10.5, 43.5, Math.PI / 2, TEAM);
  b.entity("humvee", 15.5, 43.5, Math.PI / 2, TEAM);
  b.entity("pickup", 20.5, 43.5, Math.PI / 2, TEAM);
  parkingBay(b, rect(9, 41, 3, 5));
  parkingBay(b, rect(14, 41, 3, 5));
  parkingBay(b, rect(19, 40, 3, 7));
  b.block(rect(13, 39, 2, 1), "low", { wall: "crate" });
  b.block(rect(18, 39, 1, 1), "low", { wall: "crate" });
  b.prop("barrel", 22.4, 39.7).prop("barrel", 22.5, 40.6).prop("barrel", 8.4, 47.4);
  b.prop("lantern", 13, 45.5).prop("lantern", 18, 45.5);
  // The apron: concrete, the tanks parked nose to the road.
  b.ground(rect(7, 49, 17, 13), "concrete");
  b.entity("tank", 16, 53, 0, TEAM);
  b.entity("tank", 16, 58, 0, TEAM);
  parkingBay(b, rect(12, 51, 8, 4));
  parkingBay(b, rect(12, 56, 8, 4));
  // Tyre-worn drums and a crate stack at the apron's edge.
  b.prop("barrel", 8.4, 50.4).prop("barrel", 9.2, 50.1).prop("barrel", 8.6, 51.2);
  b.block(rect(7, 59, 2, 2), "wall", { wall: "crate" });
  b.prop("floodlight", 22.5, 49.5, { rot: (3 * Math.PI) / 4 });
  b.waypoint(15, 45).waypoint(10, 56).waypoint(21, 60);
}

function commandYard(b: MapBuilder): void {
  // Containers in rows, lanes between them.
  for (const [x, y, w] of [[33, 41, 6], [41, 41, 3], [33, 45, 4], [39, 45, 5], [35, 49, 6]] as const) b.block(rect(x, y, w, 2), "wall", { wall: "metal" });
  // The command post: a plastered block with a room inside, its door on the road.
  building(b, rect(33, 53, 10, 8), { height: "wall", wall: "concrete", hollow: "concrete", doors: [{ x: 37, y: 60, w: 2 }, { x: 42, y: 56, w: 2 }] });
  b.prop("lantern", 37.5, 56.5);
  b.block(rect(34, 54, 2, 1), "low", { wall: "crate" });
  // The supply dump: crate stacks and drums behind a sandbag wall.
  b.block(rect(45, 49, 2, 2), "wall", { wall: "crate" });
  b.block(rect(47, 49, 1, 1), "low", { wall: "crate" });
  b.block(rect(48, 52, 2, 1), "wall", { wall: "crate" });
  b.block(rect(45, 55, 1, 2), "low", { wall: "crate" });
  b.block(rect(45, 59, 5, 1), "low", { wall: "sandbag" });
  for (const [x, y] of [[48.6, 55.6], [49.4, 56.3], [48.5, 57.1], [50.6, 54.5]] as const) b.prop("barrel", x, y);
  b.prop("floodlight", 50.5, 47.5, { rot: (3 * Math.PI) / 4 });
  // An MP9 in the command post (CS: the task force's SMG).
  b.entity("item", 40.5, 58.5, 0, { item: "mp9" });
  // An M32 grenade launcher at the supply dump, behind its sandbags (Phase 5).
  b.entity("item", 46.5, 57.8, 0, { item: "m32" });
  b.waypoint(36, 43).waypoint(46, 47).waypoint(38, 57).waypoint(48, 53);
}

function spawnYard(b: MapBuilder): void {
  // The barracks along the road.
  building(b, rect(9, 63, 13, 7), { height: "tall", wall: "plaster", vents: [[12, 65], [18, 66]] });
  // The spawn square: paving, the racks against the west wall.
  b.ground(rect(7, 73, 15, 13), "paving");
  // The task force's rifle on the first rack (CS: the counter-terrorists' M4).
  b.prop("rack", 7.6, 75.5, { rot: 0, weapon: "m4a4" });
  b.prop("rack", 7.6, 79.5, { rot: 0, weapon: "longshot" });
  // (The old M1 Garand, between the Longshot and the shotgun.)
  b.prop("rack", 7.6, 81.5, { rot: 0, weapon: "garand" });
  // (CS: the counter-terrorists' own shotgun.)
  b.prop("rack", 7.6, 83.5, { rot: 0, weapon: "mag7" });
  for (const [x, y] of [[11, 75], [14, 77], [11, 79], [14, 81], [11, 83], [17, 79]] as const) b.spawn(1, x, y, 0);
  // The muster point painted round the spawns; ammunition crates and drums along the square's edges.
  parkingBay(b, rect(10, 74, 9, 11));
  b.block(rect(20, 73, 2, 1), "low", { wall: "crate" });
  b.block(rect(21, 74, 1, 1), "wall", { wall: "crate" });
  b.block(rect(20, 84, 2, 1), "low", { wall: "sandbag" });
  b.prop("barrel", 8.4, 85.2).prop("barrel", 9.2, 85.5).prop("barrel", 20.6, 78.4);
  b.prop("floodlight", 21.5, 85.5, { rot: (-3 * Math.PI) / 4 });
  // Mortar pits south of the square.
  mortarPit(b, 12, 90, "n", -Math.PI / 4, "earth", TEAM);
  mortarPit(b, 19, 90, "n", -Math.PI / 6, "earth", TEAM);
  // The counter-terrorists' auto-sniper, left by the square's sandbags.
  b.entity("item", 20.5, 82.5, 0, { item: "scar20" });
  b.waypoint(15, 72).waypoint(18, 76).waypoint(15, 87).waypoint(22, 93);
}

function helipadYard(b: MapBuilder): void {
  helipad(b, 35, 75, 13, "asphalt");
  b.prop("floodlight", 34.5, 74.5, { rot: Math.PI / 4 });
  b.prop("floodlight", 48.5, 87.5, { rot: (-3 * Math.PI) / 4 });
  // The ops hut and the drone station beside it.
  building(b, rect(33, 89, 7, 5), { height: "wall", wall: "concrete", hollow: "concrete", doors: [{ x: 36, y: 89, w: 2 }] });
  b.prop("lantern", 36.5, 91.5);
  // The drone pilot's MP7 in the ops hut.
  b.entity("item", 38.5, 91.5, 0, { item: "mp7" });
  b.entity("drone-station", 42.5, 91.5, -Math.PI / 2, TEAM);
  b.prop("barrel", 41.3, 94.3).prop("barrel", 42.2, 94.8);
  b.waypoint(41, 73).waypoint(34, 86).waypoint(43, 94);
}

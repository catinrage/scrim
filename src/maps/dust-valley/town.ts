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
import { rect, sandbagNest, wallRing, type MapBuilder } from "../builder";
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
  sandbagNest(b, 163, 42, "s", "mg", RAIDERS, -Math.PI / 2);
  // The south-west gate's posts.
  b.block(rect(122, 98, 2, 2), "tall", { trim: true });
  b.block(rect(122, 106, 2, 2), "tall", { trim: true });
  b.waypoint(118, 66).waypoint(114, 60).waypoint(119, 102).waypoint(156, 44);
}

/** The plaza where the streets meet. */
function plaza(b: MapBuilder): void {
  b.ground(rect(146, 57, 21, 21), "paving");
  // Stone setts where the streets cross it, so they read on through.
  b.paint(rect(152, 57, 8, 21), "stone");
  b.paint(rect(146, 62, 21, 10), "stone");
  // The fountain on the north-east corner of the crossing, palms on the others.
  b.ground(rect(161, 58, 4, 4), "stone");
  b.prop("well", 163, 60);
  b.prop("palm", 147.8, 58.7, { scale: 1.1 }).prop("palm", 165.6, 76.4, { scale: 1.05 }).prop("palm", 166.4, 57.6, { scale: 0.9 });
  // Technicals parked at the plaza's edges.
  b.entity("pickup", 148.5, 74.5, -Math.PI / 2, RAIDERS);
  b.entity("pickup", 162.5, 74.5, -Math.PI / 2, RAIDERS);
  b.prop("streetlight", 146.6, 77.4, { rot: -Math.PI / 4 });
  b.prop("streetlight", 166.4, 57.6, { rot: (3 * Math.PI) / 4 });
  b.waypoint(149, 66).waypoint(163, 66).waypoint(156, 58).waypoint(156, 76).waypoint(160, 62);
}

/** The spawn square at the east end, reached from the plaza by the east street. */
function spawnSquare(b: MapBuilder): void {
  b.ground(rect(166, 63, 6, 8), "stone");
  b.ground(rect(172, 62, 14, 17), "paving");
  b.prop("rack", 185.4, 66.5, { rot: Math.PI, weapon: "carbine" });
  b.prop("rack", 185.4, 70.5, { rot: Math.PI, weapon: "longshot" });
  b.prop("rack", 185.4, 74.5, { rot: Math.PI, weapon: "scattergun" });
  for (const [x, y] of [[176, 66], [179, 68], [176, 70], [179, 72], [176, 74], [173, 70]] as const) b.spawn(0, x, y, Math.PI);
  b.entity("drone-station", 183.5, 63.5, Math.PI, RAIDERS);
  b.prop("barrel", 172.6, 77.4).prop("barrel", 173.4, 77.7);
  b.prop("palm", 172.8, 62.8, { scale: 0.95 });
  b.waypoint(181, 64).waypoint(181, 76).waypoint(169, 67);
}

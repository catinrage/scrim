/**
 * The village on the north road, north-east: mud-brick and whitewashed houses
 * either side of the road and round the square where it ends — some solid,
 * some with a room you walk into, several with a yard behind a low wall — a
 * mosque with its dome and minaret, a palm grove against the north ridge,
 * livestock pens, the well under palms on the square, packed-earth lanes
 * between the houses. The road on south from the square is the way into
 * town.
 */
import type { WallName } from "../../sim/map-types";
import { building, opening, patch, rect, sandbagNest, type Door, type MapBuilder, type Rect } from "../builder";

interface House {
  readonly r: Rect;
  readonly tall?: boolean;
  readonly wall: WallName;
  /** A room inside, with these doors (at least two tiles wide). */
  readonly doors?: readonly Door[];
  /** A yard behind a low wall round this rectangle (the house inside it), its gate here. */
  readonly yard?: { readonly r: Rect; readonly gate: Door };
  readonly domes?: readonly (readonly [number, number])[];
  readonly vents?: readonly (readonly [number, number])[];
}

const HOUSES: readonly House[] = [
  // North of the road, west to east.
  { r: rect(120, 12, 6, 5), tall: true, wall: "sandstone", vents: [[122, 14]] },
  { r: rect(129, 10, 6, 5), wall: "plaster", doors: [{ x: 131, y: 14, w: 2 }], yard: { r: rect(128, 9, 10, 10), gate: { x: 131, y: 18, w: 2 } } },
  { r: rect(140, 13, 7, 5), tall: true, wall: "sandstone", domes: [[143, 15]] },
  { r: rect(149, 8, 5, 6), wall: "sandstone", doors: [{ x: 150, y: 13, w: 2 }] },
  { r: rect(140, 7, 5, 4), wall: "plaster" },
  // South of the road.
  { r: rect(120, 32, 5, 5), wall: "sandstone", doors: [{ x: 121, y: 32, w: 2 }] },
  { r: rect(128, 35, 7, 5), tall: true, wall: "plaster", vents: [[130, 37], [133, 36]], yard: { r: rect(127, 31, 9, 10), gate: { x: 130, y: 31, w: 2 } } },
  { r: rect(138, 32, 5, 4), wall: "sandstone" },
  { r: rect(138, 38, 6, 5), tall: true, wall: "sandstone", doors: [{ x: 140, y: 38, w: 2 }] },
  { r: rect(146, 31, 5, 4), wall: "plaster", doors: [{ x: 148, y: 31, w: 2 }] },
  // East of the square.
  { r: rect(166, 28, 6, 5), tall: true, wall: "sandstone", vents: [[168, 30]] },
  { r: rect(177, 25, 5, 5), wall: "plaster", doors: [{ x: 177, y: 27, w: 2 }], yard: { r: rect(174, 24, 9, 9), gate: { x: 179, y: 32, w: 2 } } },
  { r: rect(168, 36, 7, 5), tall: true, wall: "plaster", domes: [[171, 38]] },
  { r: rect(177, 36, 6, 5), wall: "sandstone", doors: [{ x: 179, y: 36, w: 2 }] },
];

export function village(b: MapBuilder): void {
  // Trampled earth round the houses and the square.
  patch(b, 156, 25, 10, "earth", 500, undefined, 1.3);
  patch(b, 134, 16, 9, "earth", 501, (x, y) => b.floorAt(x, y) === "sand", 1.4);
  patch(b, 136, 36, 8, "earth", 502, (x, y) => b.floorAt(x, y) === "sand", 1.4);
  patch(b, 174, 32, 8, "earth", 503, (x, y) => b.floorAt(x, y) === "sand", 1);
  for (const h of HOUSES) house(b, h);
  mosque(b);
  square(b);
  grove(b);
  pens(b);
  b.entity("pickup", 162.5, 33.5, Math.PI / 2);
  b.entity("car", 125.5, 20.5, 0);
  sandbagNest(b, 121, 42, "e", "mg", { team: 0 }, Math.PI);
  b.entity("item", 151.5, 36.5, 0, { item: "galil" });
  // A Nova by the pens.
  b.entity("item", 170.5, 34.5, 0, { item: "nova" });
  for (const [x, y] of [[124, 19], [135, 21], [132, 13], [146, 19], [133, 33], [142, 37], [150, 42], [163, 21], [170, 34], [180, 33], [172, 22], [158, 36], [126, 38]] as const) b.waypoint(x, y);
}

function house(b: MapBuilder, h: House): void {
  if (h.yard) {
    b.ground(h.yard.r, "earth");
    b.ring(h.yard.r, "low");
    opening(b, h.yard.r, h.yard.gate, "earth", false);
  }
  building(b, h.r, { height: h.tall ? "tall" : "wall", wall: h.wall, ...(h.doors ? { hollow: "earth", doors: h.doors } : {}), domes: h.domes, vents: h.vents });
  if (h.doors) b.prop("lantern", h.r.x0 + (h.r.x1 - h.r.x0) / 2, h.r.y0 + (h.r.y1 - h.r.y0) / 2);
}

/** The mosque: a whitewashed hall under a great dome, a small dome at each corner, its minaret, a walled forecourt. */
function mosque(b: MapBuilder): void {
  b.ground(rect(163, 9, 15, 13), "paving");
  b.ring(rect(163, 9, 15, 13), "low", { wall: "plaster" });
  b.ground(rect(169, 21, 3, 1), "paving");
  building(b, rect(166, 12, 9, 7), { height: "tall", wall: "plaster" });
  b.prop("dome", 170.5, 15.5, { scale: 2.3 });
  for (const [x, y] of [[166.5, 12.5], [174.5, 12.5], [166.5, 18.5], [174.5, 18.5]] as const) b.prop("dome", x, y, { scale: 0.75 });
  b.block(rect(176, 9, 2, 2), "tall", { wall: "plaster", trim: true });
  b.prop("dome", 177, 10, { scale: 0.9 });
  b.prop("palm", 164.8, 19.6).prop("palm", 176.2, 19.7, { scale: 0.9 });
  // A UMP-45 in the courtyard, by the west wall.
  b.entity("item", 164.5, 14.5, 0, { item: "ump45" });
  b.waypoint(170, 19);
}

/** The square at the road's end: the well under palms, crates and drums at a stall. */
function square(b: MapBuilder): void {
  b.ground(rect(159, 17, 5, 5), "paving");
  b.prop("well", 161.5, 19.5);
  b.prop("palm", 159.3, 17.2, { scale: 1.1 }).prop("palm", 164.2, 22.1).prop("palm", 150.6, 20.4, { scale: 0.95 });
  // A market on the square: two stalls under striped awnings, crates and drums, a lantern each.
  for (const y0 of [24, 28]) {
    b.ground(rect(161, y0, 3, 2), "earth", { covered: true });
    for (let x = 161; x < 164; x++) b.prop("awning", x + 0.5, y0 + 1.5);
    b.block(rect(162, y0, 1, 1), "low", { wall: "crate" });
    b.prop("lantern", 162.5, y0 + 1.2);
  }
  b.prop("barrel", 164.4, 24.4).prop("barrel", 164.6, 28.5);
  b.prop("barrel", 145.2, 36.2).prop("barrel", 146, 36.6);
  b.prop("streetlight", 151.4, 21.4, { rot: Math.PI / 4 });
}

/** A grove of date palms in rows against the north ridge, west of the village, on earth. */
function grove(b: MapBuilder): void {
  const r = b.rng(510);
  for (let row = 0; row < 3; row++) {
    for (let k = 0; k < 5; k++) {
      const x = 104 + k * 3.2 + (row % 2) * 1.6 + r.range(-0.4, 0.4);
      const y = 10.6 + row * 3 + r.range(-0.3, 0.3);
      if (!b.isOpen(Math.floor(x), Math.floor(y))) continue;
      b.paint(rect(Math.floor(x) - 1, Math.floor(y) - 1, 3, 3), "earth", (tx, ty) => b.isOpen(tx, ty));
      b.prop("palm", x, y, { scale: 0.85 + r.range(0, 0.3) });
    }
  }
}

/** Livestock pens: low stone walls round trampled earth, a gap to drive the flock through. */
function pens(b: MapBuilder): void {
  for (const [x, y, w, h, gx, gy] of [[143, 38, 7, 5, 145, 38], [180, 12, 6, 6, 180, 14]] as const) {
    b.ground(rect(x, y, w, h), "earth");
    b.ring(rect(x, y, w, h), "low");
    b.ground(gx === x ? rect(gx, gy, 1, 2) : rect(gx, gy, 2, 1), "earth");
  }
}

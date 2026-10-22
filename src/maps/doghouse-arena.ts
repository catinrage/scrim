/** The compact fighting yard, offset below Doghouse's expanded cell banks. */
import { rect, type MapBuilder } from "./builder";
import { doghouseDetails } from "./doghouse-details";
import { doghouseClutter } from "./doghouse-clutter";
import { doghouseTerrain } from "./doghouse-terrain";
import { TILE_FLAG } from "../sim/map-types";

export function doghouseArena(b: MapBuilder, shift: number): void {
  const box = (x: number, y: number, w: number, h: number) => rect(x, y + shift, w, h);
  const prop: MapBuilder["prop"] = (kind, x, y, opts) => b.prop(kind, x, y + shift, opts);
  const zone: MapBuilder["entity"] = (kind, x, y, angle, params) => b.entity(kind, x, y + shift, angle, params);
  b.ground(box(2, 17, 59, 39), "sand");
  b.ring(box(2, 17, 59, 39), "tall", { wall: "plaster", trim: true });
  b.ground(box(3, 32, 57, 9), "concrete", { cracks: true });
  b.ground(box(27, 26, 9, 21), "paving", { cracks: true });
  for (const x of [15, 44]) for (const y of [22, 47]) {
    b.block(box(x, y, 4, 3), "wall", { wall: "crate", roof: "planks" });
    b.block(box(x + 1, y + 5, 2, 1), "low", { wall: "sandbag" });
  }
  for (const x of [22, 39]) {
    b.block(box(x, 31, 2, 4), "wall", { wall: "concrete", trim: true });
    b.block(box(x, 39, 2, 4), "wall", { wall: "concrete", trim: true });
  }
  for (const y of [21, 48]) {
    b.block(box(29, y, 5, 4), "tall", { wall: "metal", trim: true });
    prop("vent", 31.5, y + 2);
  }
  for (const y of [34, 40]) b.block(box(30, y, 3, 1), "low", { wall: "sandbag" });
  for (const x of [12, 51]) for (const y of [20, 53]) prop("barrel", x, y);
  doghouseDetails(b, shift);
  for (const x of [7, 20, 31, 43, 56]) for (const y of [27, 36, 45]) b.waypoint(x, y + shift);
  zone("callout", 7, 36, 0, { name: "Doghouse entry 0", team: 0, w: 6, h: 20 });
  zone("callout", 56, 36, 0, { name: "Doghouse entry 1", team: 1, w: 6, h: 20 });
  zone("callout", 31.5, 36.5, 0, { name: "Doghouse arena", w: 57, h: 37 });
  doghouseClutter(b, shift);
  doghouseTerrain(b, shift);
  // A clear loading apron on the defenders' half: the objective has three open approaches.
  b.paint(box(45, 33, 7, 7), "concrete");
  b.flag(box(45, 33, 7, 7), TILE_FLAG.Bay);
  // Weathered apron paint forms a large A, readable from the overhead camera.
  for (const [row, pattern] of ["010", "101", "111", "101", "101"].entries()) {
    for (let col = 0; col < 3; col++) if (pattern[col] === "1") b.flag(box(47 + col, 34 + row, 1, 1), TILE_FLAG.Paint);
  }
  prop("sign", 51.7, 32.7, { label: "A", rot: Math.PI / 2, scale: 1.1 });
  zone("site", 48.5, 36.5, 0, { name: "A", w: 7, h: 7 });
}

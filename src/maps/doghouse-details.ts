/** Loading docks, a crossing and courtyard landmarks, fitted to Doghouse's compact arena. */
import { TILE_FLAG } from "../sim/map-types";
import { parkingBay, rect, type MapBuilder } from "./builder";

export function doghouseDetails(b: MapBuilder, shift = 0): void {
  const box = (x: number, y: number, w: number, h: number) => rect(x, y + shift, w, h);
  const prop: MapBuilder["prop"] = (kind, x, y, opts) => b.prop(kind, x, y + shift, opts);
  const zone: MapBuilder["entity"] = (kind, x, y, angle, params) => b.entity(kind, x, y + shift, angle, params);
  b.paint(box(3, 35, 57, 3), "asphalt");
  b.flag(box(4, 36, 55, 1), TILE_FLAG.Lane);
  for (const x of [4, 53]) {
    b.paint(box(x, 26, 6, 20), "paving");
    b.flag(box(x, 26, 6, 20), TILE_FLAG.Bay);
  }
  for (const x of [13, 43]) for (const y of [20, 45]) {
    b.paint(box(x, y, 7, 9), "concrete");
    parkingBay(b, box(x, y, 7, 9));
  }
  for (const x of [13, 48]) for (const y of [23, 48]) b.block(box(x, y, 2, 2), "low", { wall: "crate", roof: "planks", trim: true });
  for (const y of [24, 49]) for (const x of [20.2, 42.8]) {
    prop("barrel", x, y, { scale: 0.8 });
    prop("barrel", x + (x < 31.5 ? 0.8 : -0.8), y + 0.6, { scale: 0.7 });
  }
  for (const y of [21, 48]) {
    b.flag(box(29, y, 5, 4), TILE_FLAG.Trim);
    prop("vent", 30, y + 1, { scale: 0.55 });
    prop("vent", 32.7, y + 2.7, { scale: 0.45, rot: Math.PI / 2 });
  }
  b.cover(box(29, 25, 5, 1));
  b.cover(box(29, 47, 5, 1));
  prop("awning", 31.5, 25.3, { scale: 0.9 });
  prop("awning", 31.5, 47.7, { rot: Math.PI, scale: 0.9 });
  prop("bulkhead", 31.5, 25.05, { rot: Math.PI / 2 });
  prop("bulkhead", 31.5, 47.95, { rot: -Math.PI / 2 });
  for (const x of [7, 56]) for (const y of [21, 52]) {
    b.paint(box(x - 2, y - 2, 4, 4), "stone");
    b.paint(box(x - 1, y - 1, 2, 2), "earth");
    prop("palm", x, y, { scale: 0.7 });
  }
  b.paint(box(29, 28, 5, 4), "stone");
  prop("well", 31.5, 30, { scale: 0.7 });
  b.paint(box(30, 43, 3, 3), "earth");
  prop("palm", 31.5, 44.5, { scale: 0.75 });
  zone("callout", 31.5, 30, 0, { name: "Well court", w: 9, h: 8 });
  zone("callout", 31.5, 44.5, 0, { name: "Palm court", w: 9, h: 8 });
  zone("callout", 31.5, 36.5, 0, { name: "Crossing", w: 18, h: 9 });
  for (const [x, name] of [[7, "West yard"], [56, "East yard"]] as const) zone("callout", x, 36, 0, { name, w: 6, h: 20 });
  for (const x of [9, 23, 40, 54]) {
    for (const y of [17, 55]) b.block(box(x - 1, y, 2, 1), "tall", { wall: "metal", trim: true });
    prop("bulkhead", x, 18.1, { rot: Math.PI / 2 });
    prop("bulkhead", x, 54.9, { rot: -Math.PI / 2 });
  }
  for (const x of [3.7, 59.3]) for (const y of [31, 42]) prop("streetlight", x, y, { rot: x < 31.5 ? 0 : Math.PI });
  for (const [x, y] of [[11, 19], [50, 19], [11, 52], [50, 52], [24, 26], [37, 45]] as const) b.flag(box(x, y, 2, 2), TILE_FLAG.Rubble | TILE_FLAG.Cracks);
}

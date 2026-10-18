/** Loading docks, a crossing and courtyard landmarks, fitted to Doghouse's compact arena. */
import { TILE_FLAG } from "../sim/map-types";
import { parkingBay, rect, type MapBuilder } from "./builder";

export function doghouseDetails(b: MapBuilder): void {
  b.paint(rect(3, 35, 57, 3), "asphalt");
  b.flag(rect(4, 36, 55, 1), TILE_FLAG.Lane);
  for (const x of [4, 53]) {
    b.paint(rect(x, 26, 6, 20), "paving");
    b.flag(rect(x, 26, 6, 20), TILE_FLAG.Bay);
  }
  for (const x of [13, 43]) for (const y of [20, 45]) {
    b.paint(rect(x, y, 7, 9), "concrete");
    parkingBay(b, rect(x, y, 7, 9));
  }
  for (const x of [13, 48]) for (const y of [23, 48]) b.block(rect(x, y, 2, 2), "low", { wall: "crate", roof: "planks", trim: true });
  for (const y of [24, 49]) for (const x of [20.2, 42.8]) {
    b.prop("barrel", x, y, { scale: 0.8 });
    b.prop("barrel", x + (x < 31.5 ? 0.8 : -0.8), y + 0.6, { scale: 0.7 });
  }
  for (const y of [21, 48]) {
    b.flag(rect(29, y, 5, 4), TILE_FLAG.Trim);
    b.prop("vent", 30, y + 1, { scale: 0.55 });
    b.prop("vent", 32.7, y + 2.7, { scale: 0.45, rot: Math.PI / 2 });
  }
  b.cover(rect(29, 25, 5, 1));
  b.cover(rect(29, 47, 5, 1));
  b.prop("awning", 31.5, 25.3, { scale: 0.9 });
  b.prop("awning", 31.5, 47.7, { rot: Math.PI, scale: 0.9 });
  b.prop("bulkhead", 31.5, 25.05, { rot: Math.PI / 2 });
  b.prop("bulkhead", 31.5, 47.95, { rot: -Math.PI / 2 });
  for (const x of [7, 56]) for (const y of [21, 52]) {
    b.paint(rect(x - 2, y - 2, 4, 4), "stone");
    b.paint(rect(x - 1, y - 1, 2, 2), "earth");
    b.prop("palm", x, y, { scale: 0.7 });
  }
  b.paint(rect(29, 28, 5, 4), "stone");
  b.prop("well", 31.5, 30, { scale: 0.7 });
  b.paint(rect(30, 43, 3, 3), "earth");
  b.prop("palm", 31.5, 44.5, { scale: 0.75 });
  b.entity("callout", 31.5, 30, 0, { name: "Well court", w: 9, h: 8 });
  b.entity("callout", 31.5, 44.5, 0, { name: "Palm court", w: 9, h: 8 });
  b.entity("callout", 31.5, 36.5, 0, { name: "Crossing", w: 18, h: 9 });
  for (const [x, name] of [[7, "West yard"], [56, "East yard"]] as const) b.entity("callout", x, 36, 0, { name, w: 6, h: 20 });
  for (const x of [9, 23, 40, 54]) {
    for (const y of [17, 55]) b.block(rect(x - 1, y, 2, 1), "tall", { wall: "metal", trim: true });
    b.prop("bulkhead", x, 18.1, { rot: Math.PI / 2 });
    b.prop("bulkhead", x, 54.9, { rot: -Math.PI / 2 });
  }
  for (const x of [3.7, 59.3]) for (const y of [31, 42]) b.prop("streetlight", x, y, { rot: x < 31.5 ? 0 : Math.PI });
  for (const [x, y] of [[11, 19], [50, 19], [11, 52], [50, 52], [24, 26], [37, 45]] as const) b.flag(rect(x, y, 2, 2), TILE_FLAG.Rubble | TILE_FLAG.Cracks);
}

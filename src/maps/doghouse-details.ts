/** The Doghouse yard's dressing: worn loading docks, a marked crossing, shaded walls and courtyard landmarks. */
import { TILE_FLAG } from "../sim/map-types";
import { parkingBay, rect, type MapBuilder } from "./builder";

export function doghouseDetails(b: MapBuilder): void {
  // Asphalt through the concrete apron, with dashed lane paint and loading-bay outlines behind the cover.
  b.paint(rect(4, 44, 76, 4), "asphalt");
  b.flag(rect(5, 45, 74, 2), TILE_FLAG.Lane);
  for (const x of [6, 70]) {
    b.paint(rect(x, 33, 8, 26), "paving");
    b.flag(rect(x, 33, 8, 26), TILE_FLAG.Bay);
  }
  for (const x of [18, 58]) for (const y of [25, 58]) {
    b.paint(rect(x, y, 8, 10), "concrete");
    parkingBay(b, rect(x, y, 8, 10));
  }

  // Small pallets and paired drums sit beside the existing crate stacks, away from the arrival pads and lanes.
  for (const x of [18, 64]) for (const y of [28, 61]) {
    b.block(rect(x, y, 2, 2), "low", { wall: "crate", roof: "planks", trim: true });
  }
  for (const y of [29, 62]) for (const x of [26.2, 57.8]) {
    const inward = x < 42 ? 1 : -1;
    b.prop("barrel", x, y, { scale: 0.9 });
    b.prop("barrel", x + inward * 0.9, y + 0.7, { scale: 0.8 });
  }

  // The two steel sheds have sheltered loading thresholds, vents and lights instead of bare flat roofs.
  for (const y of [25, 62]) {
    b.flag(rect(39, y, 6, 5), TILE_FLAG.Trim);
    b.prop("vent", 40.2, y + 1.2, { scale: 0.65 });
    b.prop("vent", 43.5, y + 3.5, { scale: 0.55, rot: Math.PI / 2 });
  }
  b.cover(rect(39, 30, 6, 2));
  b.cover(rect(39, 60, 6, 2));
  b.prop("awning", 42, 30.3, { rot: 0, scale: 1.2 });
  b.prop("awning", 42, 61.7, { rot: Math.PI, scale: 1.2 });
  b.prop("bulkhead", 42, 30.05, { rot: Math.PI / 2 });
  b.prop("bulkhead", 42, 61.95, { rot: -Math.PI / 2 });

  // Four planters soften the empty corners. Their trunks and all other props stay outside the entry grids.
  for (const x of [9, 75]) for (const y of [25, 67]) {
    b.paint(rect(x - 2, y - 2, 4, 4), "stone");
    b.paint(rect(x - 1, y - 1, 2, 2), "earth");
    b.prop("palm", x, y, { scale: 0.85 });
  }
  b.paint(rect(39, 34, 6, 6), "stone");
  b.prop("well", 42, 36.5, { scale: 0.85 });
  b.paint(rect(40, 54, 4, 4), "earth");
  b.prop("palm", 42, 55.5, { scale: 0.9 });
  b.entity("callout", 42, 36.5, 0, { name: "Well court", w: 12, h: 10 });
  b.entity("callout", 42, 55.5, 0, { name: "Palm court", w: 12, h: 10 });
  b.entity("callout", 42, 46, 0, { name: "Crossing", w: 24, h: 12 });
  for (const [x, name] of [[10, "West yard"], [74, "East yard"]] as const) b.entity("callout", x, 46, 0, { name, w: 6, h: 24 });

  // Corrugated panels and warm wall fixtures break up the long enclosure. Posts face into the yard.
  for (const x of [12, 30, 54, 72]) {
    b.block(rect(x - 1, 20, 2, 1), "tall", { wall: "metal", trim: true });
    b.block(rect(x - 1, 71, 2, 1), "tall", { wall: "metal", trim: true });
    b.prop("bulkhead", x, 21.1, { rot: Math.PI / 2 });
    b.prop("bulkhead", x, 70.9, { rot: -Math.PI / 2 });
  }
  for (const x of [5.2, 78.8]) for (const y of [39, 53]) b.prop("streetlight", x, y, { rot: x < 42 ? 0 : Math.PI });
  for (const [x, y, w, h] of [[15, 23, 3, 2], [66, 23, 3, 2], [15, 67, 3, 2], [66, 67, 3, 2], [32, 32, 3, 3], [49, 57, 3, 3]] as const) b.flag(rect(x, y, w, h), TILE_FLAG.Rubble | TILE_FLAG.Cracks);
}

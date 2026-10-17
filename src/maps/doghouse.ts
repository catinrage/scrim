/** Doghouse: 32 isolated weapon cells above a symmetric, three-lane fighting yard. Rules live in the server script. */
import { encodeMap, MapBuilder, rect } from "./builder";
import { TILE_FLAG, type MapDef } from "../sim/map-types";
import { doghouseDetails } from "./doghouse-details";

export function buildDoghouse(): MapDef {
  const b = new MapBuilder(84, 76, 0xd096, "gravel");
  b.ring(rect(0, 0, 84, 76), "tall", { wall: "concrete", trim: true });

  // Each cell has its own walls: no walking, knifing or shooting into a neighbour's draw.
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 16; col++) {
      const x = 2 + col * 5;
      const y = 2 + row * 6;
      b.ground(rect(x, y, 5, 5), "concrete");
      b.ring(rect(x, y, 5, 5), "tall", { wall: col < 8 ? "plaster" : "metal", trim: true });
      b.paint(rect(x + 1, y + 1, 3, 1), "paving");
      b.paint(rect(x + 2, y + 2, 1, 1), "paving");
      b.flag(rect(x + 2, y + 2, 1, 1), TILE_FLAG.Bay);
      b.spawn(col < 8 ? 0 : 1, x + 1, y + 2, 0);
      b.prop("sign", x + 2.5, y + 0.6, { label: String(row * 16 + col + 1).padStart(2, "0"), rot: Math.PI / 2 });
      b.prop("bulkhead", x + 2.5, y + 1.05, { rot: Math.PI / 2, scale: 0.7 });
    }
  }

  // The arena is disconnected from the cells; entry regions are data the script reads, never engine id cases.
  b.ground(rect(3, 20, 78, 52), "sand");
  b.ring(rect(3, 20, 78, 52), "tall", { wall: "plaster", trim: true });
  b.ground(rect(4, 40, 76, 12), "concrete", { cracks: true });
  b.ground(rect(36, 32, 12, 28), "paving", { cracks: true });
  for (const x of [20, 59]) {
    for (const y of [27, 60]) {
      b.block(rect(x, y, 5, 4), "wall", { wall: "crate", roof: "planks" });
      b.block(rect(x + 1, y + 6, 3, 1), "low", { wall: "sandbag" });
    }
  }
  for (const x of [29, 52]) {
    b.block(rect(x, 39, 3, 5), "wall", { wall: "concrete", trim: true });
    b.block(rect(x, 49, 3, 5), "wall", { wall: "concrete", trim: true });
  }
  b.block(rect(39, 25, 6, 5), "tall", { wall: "metal", trim: true });
  b.block(rect(39, 62, 6, 5), "tall", { wall: "metal", trim: true });
  b.prop("vent", 42, 27.5);
  b.prop("vent", 42, 64.5);
  b.block(rect(40, 43, 4, 1), "low", { wall: "sandbag" });
  b.block(rect(40, 49, 4, 1), "low", { wall: "sandbag" });
  for (const x of [16, 68]) for (const y of [24, 68]) b.prop("barrel", x, y);
  doghouseDetails(b);
  for (const x of [10, 74]) for (const y of [34, 46, 58]) b.waypoint(x, y);
  for (const x of [26, 42, 58]) for (const y of [34, 46, 58]) b.waypoint(x, y);
  b.entity("callout", 10, 46, 0, { name: "Doghouse entry 0", team: 0, w: 8, h: 26 });
  b.entity("callout", 74, 46, 0, { name: "Doghouse entry 1", team: 1, w: 8, h: 26 });
  b.entity("callout", 42, 46, 0, { name: "Doghouse arena", w: 76, h: 50 });
  // No ordinary mode can use these sealed cells without the game script: offer the map through its server preset.
  return encodeMap(b, { id: "doghouse", name: "Doghouse", radarRange: 44, modes: [] });
}

export const DOGHOUSE = buildDoghouse();

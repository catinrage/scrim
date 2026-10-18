/** Doghouse: 32 sealed weapon cells and a compact symmetric arena. Rules live in the server script. */
import { encodeMap, MapBuilder, rect } from "./builder";
import { TILE_FLAG, type MapDef } from "../sim/map-types";
import { doghouseDetails } from "./doghouse-details";

export function buildDoghouse(): MapDef {
  // Each world dimension is 75% of the original 84 × 76.
  const b = new MapBuilder(63, 57, 0xd096, "gravel");
  b.ring(rect(0, 0, 63, 57), "tall", { wall: "concrete", trim: true });
  for (let row = 0; row < 4; row++) for (let col = 0; col < 8; col++) {
    const x = 15 + col * 4, y = 1 + row * 4, team = col < 4 ? 0 : 1;
    b.ground(rect(x, y, 4, 4), "concrete");
    b.ring(rect(x, y, 4, 4), "tall", { wall: team === 0 ? "plaster" : "metal", trim: true });
    b.paint(rect(x + 1, y + 1, 2, 2), "paving");
    b.flag(rect(x + 2, y + 1, 1, 1), TILE_FLAG.Bay);
    b.spawn(team, x + 1, y + 1, 0);
    b.prop("sign", x + 2, y + 0.55, { label: String(row * 8 + col + 1).padStart(2, "0"), rot: Math.PI / 2, scale: 0.8 });
    b.prop("bulkhead", x + 2, y + 1.05, { rot: Math.PI / 2, scale: 0.6 });
  }
  b.ground(rect(2, 17, 59, 39), "sand");
  b.ring(rect(2, 17, 59, 39), "tall", { wall: "plaster", trim: true });
  b.ground(rect(3, 32, 57, 9), "concrete", { cracks: true });
  b.ground(rect(27, 26, 9, 21), "paving", { cracks: true });
  for (const x of [15, 44]) for (const y of [22, 47]) {
    b.block(rect(x, y, 4, 3), "wall", { wall: "crate", roof: "planks" });
    b.block(rect(x + 1, y + 5, 2, 1), "low", { wall: "sandbag" });
  }
  for (const x of [22, 39]) {
    b.block(rect(x, 31, 2, 4), "wall", { wall: "concrete", trim: true });
    b.block(rect(x, 39, 2, 4), "wall", { wall: "concrete", trim: true });
  }
  for (const y of [21, 48]) {
    b.block(rect(29, y, 5, 4), "tall", { wall: "metal", trim: true });
    b.prop("vent", 31.5, y + 2);
  }
  for (const y of [34, 40]) b.block(rect(30, y, 3, 1), "low", { wall: "sandbag" });
  for (const x of [12, 51]) for (const y of [20, 53]) b.prop("barrel", x, y);
  doghouseDetails(b);
  for (const x of [7, 20, 31, 43, 56]) for (const y of [27, 36, 45]) b.waypoint(x, y);
  b.entity("callout", 7, 36, 0, { name: "Doghouse entry 0", team: 0, w: 6, h: 20 });
  b.entity("callout", 56, 36, 0, { name: "Doghouse entry 1", team: 1, w: 6, h: 20 });
  b.entity("callout", 31.5, 36.5, 0, { name: "Doghouse arena", w: 57, h: 37 });
  return encodeMap(b, { id: "doghouse", name: "Doghouse", radarRange: 33, modes: [] });
}
export const DOGHOUSE = buildDoghouse();

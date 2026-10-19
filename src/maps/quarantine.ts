/** Quarantine / Sector 09. A continuous figure-eight route around a lit supply depot, with six breach lanes. */
import { encodeMap, MapBuilder, rect } from "./builder";
import type { MapDef } from "../sim/map-types";
import { quarantineDetails } from "./quarantine-details";

export function buildQuarantine(): MapDef {
  const b = new MapBuilder(52, 46, 0xdead09, "asphalt");
  b.ring(rect(0, 0, 52, 46), "tall", { wall: "concrete", trim: true });
  b.ground(rect(2, 2, 48, 42), "gravel", { cracks: true });
  // The perimeter service road and the crossing streets are always open.
  b.ground(rect(4, 5, 44, 5), "asphalt", { cracks: true });
  b.ground(rect(4, 36, 44, 5), "asphalt", { cracks: true });
  b.ground(rect(4, 5, 5, 36), "asphalt", { cracks: true });
  b.ground(rect(43, 5, 5, 36), "asphalt", { cracks: true });
  b.ground(rect(5, 20, 42, 7), "asphalt", { cracks: true });
  b.ground(rect(23, 5, 6, 36), "paving", { cracks: true });
  // Four building masses provide a central loop, flanking paths and distinct districts.
  for (const [x, y, w, h] of [[11, 11, 9, 6], [33, 11, 8, 6], [11, 30, 9, 5], [33, 30, 8, 5]]) {
    b.block(rect(x!, y!, w!, h!), "wall", { wall: x! < 25 ? "plaster" : "metal", roof: x! < 25 ? "concrete" : "metal", trim: true });
    b.prop("vent", x! + 2.5, y! + 2.5, { scale: 1.1 });
    b.prop("vent", x! + w! - 1.5, y! + 2, { rot: Math.PI / 2 });
  }
  // Supply depot. Low cover leaves approaching threats visible.
  b.ground(rect(21, 17, 10, 12), "concrete", { cracks: true });
  b.ground(rect(24, 18, 4, 3), "metal");
  b.block(rect(21, 18, 2, 2), "low", { wall: "crate", roof: "planks" });
  b.block(rect(29, 18, 2, 2), "low", { wall: "sandbag" });
  b.block(rect(21, 27, 2, 1), "low", { wall: "sandbag" });
  b.block(rect(29, 27, 2, 1), "low", { wall: "crate", roof: "planks" });
  b.spawn(0, 25, 23, -Math.PI / 2);
  b.entity("buy-zone", 26, 20, 0, { name: "Quartermaster", team: 0, radius: 4 });
  // Breaches are authored map data: the script stays portable to another arena.
  for (const [x, y] of [[6, 7], [26, 6], [46, 7], [6, 39], [26, 39], [46, 39]]) b.spawn(1, x!, y!, 0);
  for (const [name, x, y] of [["Medical", 16, 24], ["Munitions", 37, 24], ["Workshop", 26, 33], ["Checkpoint", 26, 13]] as const) {
    b.entity("callout", x, y, 0, { name: `Loot:${name}`, radius: 2 });
    b.ground(rect(x - 1, y - 1, 3, 3), name === "Medical" ? "paving" : "metal");
  }
  for (const x of [6, 16, 26, 37, 46]) for (const y of [7, 23, 38]) b.waypoint(x, y);
  // Spawn markers win over any navigation marker on the same tile.
  for (const [x, y] of [[6, 7], [26, 6], [46, 7], [6, 39], [26, 39], [46, 39]]) b.spawn(1, x!, y!, 0);
  quarantineDetails(b);
  return encodeMap(b, { id: "quarantine", name: "Quarantine · Sector 09", radarRange: 38, modes: ["deadwatch"] });
}
export const QUARANTINE = buildQuarantine();

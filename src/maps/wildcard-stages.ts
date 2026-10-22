/** Symmetric gameplay geometry with a different material language and silhouette for each stage. */
import { rect, type MapBuilder } from "./builder";
import { TILE_FLAG, type FloorName, type WallName } from "../sim/map-types";
import { buildMoreStage, MORE_LABELS, MORE_PALETTES } from "./wildcard-stages-more";

const PALETTES: readonly [FloorName, WallName, FloorName][] = [
  ["concrete", "metal", "asphalt"], ["stone", "plaster", "grass"], ["metal", "concrete", "brick"],
  ["paving", "sandstone", "stone"], ["asphalt", "metal", "concrete"], ["concrete", "crate", "metal"],
  ["gravel", "concrete", "metal"], ["planks", "crate", "mud"], ["brick", "metal", "metal"],
  ["metal", "concrete", "paving"], ["stone", "metal", "metal"], ["asphalt", "sandbag", "concrete"], ...MORE_PALETTES,
];
const LABELS = ["DEMOLITION", "COURTYARD", "REFINERY", "OLD MINT", "LAUNCH", "FREIGHT", "SWITCHYARD", "TIMBER", "BOILERS", "INDUCTION", "PHOTON", "CHECKPOINT", ...MORE_LABELS];

export function buildStage(b: MapBuilder, index: number, x: number, y: number): void {
  const [floor, wall, accent] = PALETTES[index]!;
  const box = (dx: number, dy: number, w: number, h: number) => rect(x + dx, y + dy, w, h);
  const prop: MapBuilder["prop"] = (kind, dx, dy, opts) => b.prop(kind, x + dx, y + dy, opts);
  const block = (dx: number, dy: number, w: number, h: number, low = false) => b.block(box(dx, dy, w, h), low ? "low" : "wall", { wall, roof: accent, trim: true });
  b.ground(box(0, 0, 35, 29), floor, { cracks: true });
  b.ring(box(0, 0, 35, 29), "tall", { wall: index === 1 || index === 3 ? "plaster" : "concrete", roof: "stone", trim: true });
  b.paint(box(2, 2, 31, 3), accent);
  b.paint(box(2, 24, 31, 3), accent);
  for (const dx of [2, 29]) {
    b.paint(box(dx, 6, 4, 17), "paving");
    b.flag(box(dx, 6, 4, 17), TILE_FLAG.Bay);
  }
  // Continuous perimeter routes and open eight-player deployment banks on both sides.
  for (const dx of [9, 24]) for (const dy of [8, 20]) block(dx, dy, 2, 1, true);
  if (index === 0) { // A demolition yard, broken blast baffles and sunken-looking steel strips.
    for (const dx of [12, 21]) for (const dy of [6, 17]) block(dx, dy, 2, 5);
    for (const dy of [10, 14, 18]) b.paint(box(15, dy, 5, 1), "metal");
    b.flag(box(14, 11, 7, 7), TILE_FLAG.Bay);
  } else if (index === 1) { // A garden loop with raised planted beds; broad routes for melee.
    b.paint(box(6, 4, 23, 21), "grass");
    b.paint(box(6, 12, 23, 5), "brick");
    b.paint(box(15, 4, 5, 21), "stone");
    for (const dx of [11, 21]) for (const dy of [6, 18]) {
      block(dx, dy, 3, 4, true); prop("palm", dx + 1.5, dy + 2, { scale: .65 });
    }
    prop("well", 17.5, 10.5, { scale: .8 });
  } else if (index === 2) { // Refineries have bypasses around four pipe islands.
    for (const dx of [11, 21]) for (const dy of [6, 18]) {
      block(dx, dy, 3, 5); prop("vent", dx + 1.5, dy + 2.5, { scale: 1.2 });
    }
    b.paint(box(8, 12, 19, 5), "brick");
    for (const dx of [15, 19]) for (const dy of [3, 25]) prop("barrel", dx, dy, { scale: .85 });
  } else if (index === 3) { // The mint: colonnades give clean pistol duels and diagonal peeks.
    b.paint(box(13, 5, 9, 19), "stone");
    for (const dx of [12, 21]) for (const dy of [5, 11, 17, 23]) block(dx, dy, 2, 2);
    for (const dy of [8, 20]) b.flag(box(15, dy, 5, 1), TILE_FLAG.Paint);
  } else if (index === 4) { // Open rocket lanes, staggered blast shelters, marked launch apron.
    b.flag(box(7, 13, 21, 3), TILE_FLAG.Lane);
    for (const dx of [11, 21]) for (const dy of [5, 20]) block(dx, dy, 3, 4);
    for (const dy of [8, 18]) b.paint(box(15, dy, 5, 3), "metal");
    b.flag(box(14, 11, 7, 7), TILE_FLAG.Bay);
  } else if (index === 5) { // A freight shed: offset containers create three close combat routes.
    for (const [dx, dy] of [[10, 5], [21, 5], [16, 8], [10, 20], [21, 20]]) block(dx!, dy!, 4, 4);
    for (const dx of [8, 26]) b.paint(box(dx, 5, 1, 19), "metal");
  } else if (index === 6) { // Long sniper lanes between parallel, interrupted rail cars.
    for (const dy of [7, 20]) {
      b.paint(box(7, dy, 21, 2), "metal");
      for (const dx of [9, 21]) block(dx, dy - 1, 5, 4);
    }
    b.flag(box(7, 14, 21, 1), TILE_FLAG.Lane);
  } else if (index === 7) { // The saw mill: timber stacks around a broad, muddy central crossing.
    b.paint(box(13, 5, 9, 19), "mud"); b.paint(box(7, 12, 21, 5), "planks");
    for (const dx of [10, 22]) for (const dy of [5, 19]) block(dx, dy, 3, 5, true);
    for (const dx of [12, 22]) prop("barrel", dx, 14.5, { scale: .7 });
  } else if (index === 8) { // Four boilers with a hot central grate and side aisles.
    b.paint(box(7, 11, 21, 7), "metal");
    for (const dx of [11, 21]) for (const dy of [5, 19]) {
      block(dx, dy, 3, 5); prop("vent", dx + 1.5, dy + 2.5, { scale: 1.1 });
    }
    for (const dy of [9, 19]) b.flag(box(15, dy, 5, 1), TILE_FLAG.Bay);
  } else if (index === 9) { // Induction coils arranged around an open checkerboard test bed.
    b.paint(box(12, 6, 11, 17), "paving", (tx, ty) => (tx + ty) % 2 === 0);
    for (const dx of [11, 22]) for (const dy of [6, 13, 20]) {
      block(dx, dy, 2, 2, true); prop("vent", dx + 1, dy + 1, { scale: .75 });
    }
  } else if (index === 10) { // Beam test: wide diagonal peeks between offset optical blocks.
    for (const [dx, dy] of [[11, 5], [20, 5], [16, 8], [11, 21], [20, 21]]) block(dx!, dy!, 4, 3);
    for (const dy of [10, 18]) b.paint(box(8, dy, 19, 1), "metal");
    // Opposed practical lights reveal the crossing and the edges of cover without washing out the night.
    prop("floodlight", 8, 14.5, { rot: 0, scale: .75 });
    prop("floodlight", 27, 14.5, { rot: Math.PI, scale: .75 });
  } else if (index === 11) { // A checkpoint: barriers must be flanked; the middle is a marked road.
    b.paint(box(6, 11, 23, 7), "concrete"); b.flag(box(7, 14, 21, 1), TILE_FLAG.Lane);
    for (const dx of [11, 21]) for (const dy of [7, 18]) block(dx, dy, 3, 4, true);
    for (const dx of [16, 18]) block(dx, 5, 1, 4);
    for (const dx of [16, 18]) block(dx, 20, 1, 4);
  } else buildMoreStage(b, index, x, y);
  // Authored edge detail never crowds the routes or the team deployment pads.
  for (const dx of [7, 27]) for (const dy of [2.5, 26.5]) {
    prop("bulkhead", dx, dy, { rot: dy < 10 ? Math.PI / 2 : -Math.PI / 2, scale: .8 });
    b.flag(box(dx - 1, Math.floor(dy), 2, 1), TILE_FLAG.Rubble | TILE_FLAG.Cracks);
  }
  prop("sign", 17.5, .65, { label: LABELS[index], rot: Math.PI / 2, scale: 1.2 });
  prop("sign", 17.5, 28.3, { label: "WILDCARD", rot: -Math.PI / 2, scale: .9 });
  for (const dx of [1.25, 33.75]) for (const dy of [5, 23]) prop("streetlight", dx, dy, { rot: dx < 10 ? 0 : Math.PI, scale: .8 });
}

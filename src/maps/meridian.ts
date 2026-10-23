/**
 * Meridian (Shardfall's arena: examples/shardfall/DESIGN.md §6): a sun-temple, mirrored west to east. Each team's
 * sanctum (its spawn and shop) has three ways out, onto three routes that meet at the star-scarred plaza in the
 * middle, where the shard falls:
 *
 *  - north, the Colonnade: a long arcade of pillars in shade, open to a stone court — long sightlines between them;
 *  - middle, the Causeway: a brick walk lined with low walls, straight onto the plaza — the fast way in;
 *  - south, the Gardens: grass, hedges, palms and awnings — tight corners and shade.
 *
 * The plaza: a ring of low cover round a 7 m circle of stone, open to all three routes, with cut-throughs from the
 * colonnade and the gardens. Two crossings between the routes on each side let a team rotate. Sandstone and plaster,
 * paving and stone; lanterns down the colonnade and in the gardens for the evening.
 */
import { encodeMap, MapBuilder, rect } from "./builder";
import { TILE_FLAG, type MapDef } from "../sim/map-types";

/** The map's size (m) and its middle, where the shard falls. */
export const MERIDIAN = { w: 72, h: 48, cx: 36, cy: 24 } as const;

export function buildMeridian(): MapDef {
  const { w, h, cx, cy } = MERIDIAN;
  const b = new MapBuilder(w, h, 0x3e41d1, "sand");
  // Every side is built on the west half and mirrored: (x, w) → the same on the east.
  const both = (fn: (x: (x: number, width?: number) => number, east: boolean) => void): void => {
    fn((x) => x, false);
    fn((x, width = 1) => w - x - width, true);
  };
  b.block(rect(0, 0, w, h), "tall", { wall: "sandstone", roof: "stone", trim: true });

  both((X, east) => {
    const box = (x: number, y: number, bw: number, bh: number) => rect(X(x, bw), y, bw, bh);
    const at = (x: number) => (east ? w - x : x);
    const prop: MapBuilder["prop"] = (kind, x, y, opts) => b.prop(kind, at(x), y, opts);
    const low = (x: number, y: number, bw: number, bh: number) => b.block(box(x, y, bw, bh), "low", { wall: "sandstone", roof: "stone" });
    const wing = (x: number, y: number, bw: number, bh: number) => b.block(box(x, y, bw, bh), "tall", { wall: "plaster", roof: "brick", trim: true });

    // ---- the sanctum: spawn and shop; a metal floor half under a canopy; a gate onto the causeway, doors north and south.
    b.ground(box(1, 15, 9, 18), "metal");
    b.paint(box(3, 18, 5, 12), "paving");
    b.flag(box(3, 18, 5, 12), TILE_FLAG.Bay);
    b.cover(box(1, 15, 2, 18));
    // Its front wall steel either side of the gate (the colour of Forge's walls: the arena's own steel).
    b.block(box(10, 15, 1, 7), "wall", { wall: "metal", trim: true });
    b.block(box(10, 26, 1, 7), "wall", { wall: "metal", trim: true });
    b.block(box(1, 14, 10, 1), "wall", { wall: "plaster", trim: true });
    b.block(box(1, 33, 10, 1), "wall", { wall: "plaster", trim: true });
    b.ground(box(10, 22, 1, 4), "paving");
    b.ground(box(4, 11, 3, 4), "paving");
    b.ground(box(4, 33, 3, 4), "paving");
    for (const y of [16.5, 31.5]) prop("lantern", 1.5, y);
    for (let n = 0; n < 5; n++) for (const col of [0, 1]) b.spawn(east ? 1 : 0, at(4.5 + col * 2), 19.5 + n * 2, east ? Math.PI : 0);

    // ---- north: the colonnade (an arcade along the north wall) and the stone court in front of it.
    b.ground(box(1, 1, 35, 4), "paving", { covered: true });
    for (let x = 5; x < 35; x += 4) b.block(box(x, 4, 1, 1), "wall", { wall: "sandstone", covered: true });
    b.ground(box(1, 5, 35, 6), "stone", { cracks: true });
    for (let x = 6; x < 34; x += 8) prop("lantern", x + 0.5, 2.5);
    for (const [x, y] of [[12, 7], [20, 8], [27, 6]] as const) low(x, y, 2, 1);
    b.block(box(35, 6, 1, 3), "tall", { wall: "sandstone", roof: "stone", trim: true }); // the obelisk, half

    // ---- the wing between north and middle, a roofed crossing through it.
    wing(11, 11, 18, 4);
    wing(11, 15, 6, 6);
    wing(21, 15, 8, 6);
    b.ground(box(17, 11, 4, 10), "paving", { covered: true });

    // ---- middle: the causeway, brick, lined with low walls with gaps.
    b.ground(box(11, 21, 18, 6), "brick");
    b.paint(box(11, 23, 18, 2), "paving");
    for (const x of [13, 19, 24]) { low(x, 21, 3, 1); low(x, 26, 3, 1); }

    // ---- the wing between middle and south, a roofed crossing through it.
    wing(11, 27, 7, 6);
    wing(22, 27, 7, 6);
    wing(11, 33, 18, 4);
    b.ground(box(18, 27, 4, 10), "paving", { covered: true });

    // ---- south: the gardens — grass, hedges, palms, an awning.
    b.ground(box(1, 37, 35, 10), "grass");
    b.paint(box(6, 41, 30, 2), "stone");
    for (const [x, y, bw, bh] of [[8, 38, 3, 1], [14, 44, 4, 1], [21, 38, 1, 3], [26, 43, 1, 3], [11, 44, 1, 2], [31, 44, 3, 1]] as const) {
      b.block(box(x, y, bw, bh), "wall", { wall: "hedge", roof: "grass" });
    }
    for (const [x, y] of [[6, 39], [17, 39.5], [23, 45], [30, 39]] as const) prop("palm", x + 0.5, y, { scale: 0.85 });
    for (const [x, y] of [[13, 39], [28, 45]] as const) prop("lantern", x + 0.5, y);
    prop("awning", 16, 46, { scale: 0.9 });

    // ---- the plaza's half: walled, open onto the causeway, with a mouth north to the court and south to the gardens.
    b.ground(box(29, 13, 7, 22), "paving", { cracks: true });
    b.block(box(29, 11, 5, 2), "wall", { wall: "sandstone", roof: "stone", trim: true });
    b.block(box(29, 35, 5, 2), "wall", { wall: "sandstone", roof: "stone", trim: true });
    b.ground(box(34, 11, 2, 2), "paving");
    b.ground(box(34, 35, 2, 2), "paving");
    b.block(box(29, 13, 1, 8), "wall", { wall: "sandstone", roof: "stone", trim: true });
    b.block(box(29, 27, 1, 8), "wall", { wall: "sandstone", roof: "stone", trim: true });
    // Low cover in a broken ring 5–8 m out from the shard's circle; a pillar in each corner for long shadows.
    low(31, 18, 1, 3); low(31, 27, 1, 3); low(33, 15, 2, 1); low(33, 32, 2, 1);
    b.block(box(30, 14, 1, 1), "tall", { wall: "sandstone", roof: "stone", trim: true });
    b.block(box(30, 33, 1, 1), "tall", { wall: "sandstone", roof: "stone", trim: true });
    prop("lantern", 31.5, 14.5);
    prop("lantern", 31.5, 33.5);
  });

  // The plaza's middle: the star-scar, a ring of stone round the circle where the shard falls.
  b.paint(rect(cx - 4, cy - 4, 8, 8), "stone");
  b.paint(rect(cx - 2, cy - 2, 4, 4), "metal");
  b.flag(rect(cx - 4, cy - 4, 8, 8), TILE_FLAG.Cracks);
  b.flag(rect(cx - 3, cy - 3, 6, 6), TILE_FLAG.Bay);

  // Regions the script reads: the shard's circle, each sanctum (its shop), the three routes (callouts).
  b.entity("callout", cx, cy, 0, { name: "Shardfall:shard", w: 7, h: 7 });
  b.entity("callout", 5.5, 24, 0, { name: "Shardfall:sanctum:0", team: 0, w: 9, h: 18 });
  b.entity("callout", w - 5.5, 24, 0, { name: "Shardfall:sanctum:1", team: 1, w: 9, h: 18 });
  b.entity("callout", cx, 7, 0, { name: "Colonnade", w: 56, h: 10 });
  b.entity("callout", cx, 24, 0, { name: "Causeway", w: 56, h: 6 });
  b.entity("callout", cx, 41, 0, { name: "Gardens", w: 56, h: 10 });

  for (let y = 3; y < h - 2; y += 4) for (let x = 3; x < w - 2; x += 4) if (b.isOpen(x, y)) b.waypoint(x, y);
  return encodeMap(b, { id: "meridian", name: "Meridian", radarRange: 30, modes: ["shardfall", "shardfall-demo"] });
}

export const MERIDIAN_MAP = buildMeridian();

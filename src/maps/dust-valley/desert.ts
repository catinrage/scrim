/**
 * The open desert between the districts, dressed last so it only takes the
 * sand that is left: rock outcrops placed to break the long sightlines and
 * give the lanes cover (a rocky spine between the highway and the north
 * road, boulders along the south track and the wadi), the oasis under the
 * north ridge (palms round a well, a ruined hut), the old ruins north-east of
 * the crossroads (column stumps and broken walls on cracked paving, a
 * sniper's perch), and scattered cover — sandbag positions, crates, drums —
 * with bot waypoints across it all.
 */
import * as smath from "../../core/smath";
import { clearAround, fillCracks, nearRoad, outcrop, patch, rect, scatter, type MapBuilder, type OutcropOpts } from "../builder";
import { DISTRICTS } from "./layout";

/** Hand-placed outcrops: x, y, and their shape. */
const OUTCROPS: readonly (readonly [number, number, OutcropOpts])[] = [
  // The rocky spine between the highway and the north road.
  [62, 45, { radius: 4.5, aspect: 1.6 }],
  [78, 38, { radius: 3.5, aspect: 1.2, tall: 0.2 }],
  [86, 50, { radius: 3.8, aspect: 1.6, tall: 0.3 }],
  [50, 33, { radius: 2.2, tall: 0 }],
  [70, 34, { radius: 2.2, tall: 0, wall: 0.4 }],
  // Between the highway and the south track, along the wadi.
  [64, 86, { radius: 3, aspect: 0.8, tall: 0.15 }],
  [70, 96, { radius: 3, aspect: 1.4 }],
  [48, 103, { radius: 2.6, aspect: 1.3 }],
  // South of the track, under the south ridge.
  [40, 118, { radius: 2.5, tall: 0 }],
  [67, 119, { radius: 3.2, aspect: 1.5 }],
  [15, 110, { radius: 3, aspect: 1.2 }],
  // North, round the oasis and under the ridge.
  [36, 10, { radius: 3.2, aspect: 1.4 }],
  [88, 16, { radius: 2.4, tall: 0.2 }],
  [16, 22, { radius: 3, aspect: 0.8 }],
];

export function desert(b: MapBuilder): void {
  // Several humps each, ragged: rock, not stepped cones — kept off the roads and a stride clear of what is built.
  const built = new Uint8Array(b.w * b.h);
  b.each({ x0: 0, y0: 0, x1: b.w, y1: b.h }, (x, y, _i) => {
    if (b.isOpen(x, y)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (b.inside(x + dx, y + dy)) built[b.index(x + dx, y + dy)] = 1;
  });
  const free = (x: number, y: number) => !b.isRoad(x, y) && built[b.index(x, y)] === 0;
  OUTCROPS.forEach(([x, y, o], i) => outcrop(b, x, y, { material: "rock", lobes: o.radius > 3 ? 3 : 2, ragged: 0.6, ...o }, 600 + i, free));
  fillCracks(b, "rock");
  oasis(b);
  ruins(b);
  cover(b);
  boulders(b);
  for (const [x, y] of [[40, 30], [52, 36], [70, 40], [84, 32], [56, 52], [80, 56], [110, 56], [115, 76], [104, 86], [70, 78], [58, 92], [44, 112], [64, 104], [86, 122 - 8], [50, 18], [72, 18], [96, 12], [16, 30], [14, 104], [124, 110], [118, 88]] as const) {
    if (b.isOpen(x, y)) b.waypoint(x, y);
  }
}

/** The oasis: a well among palms on a patch of earth, a ruined hut (a rifle left in it), a pickup left in the shade. */
function oasis(b: MapBuilder): void {
  patch(b, 60, 13, 6, "earth", 610, (x, y) => b.isOpen(x, y), 1.5);
  b.ground(rect(58, 11, 4, 4), "paving", { cracks: true });
  b.prop("well", 60, 13);
  b.entity("pickup", 50.5, 14.5, -Math.PI / 3);
  const r = b.rng(611);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + r.range(-0.25, 0.25);
    const d = 4.2 + r.range(0, 2.4);
    const x = 60 + smath.cos(a) * d * 1.5;
    const y = 13 + smath.sin(a) * d * 0.8;
    if (clearAround(b, x, y, 0.8) && smath.hypot(x - 50.5, y - 14.5) > 4) b.prop("palm", x, y, { scale: 0.85 + r.range(0, 0.35) });
  }
  // The hut: two walls standing in an L, the others fallen to low rubble with gaps between.
  b.block(rect(69, 9, 5, 1), "wall", { cracks: true });
  b.block(rect(69, 10, 1, 3), "wall", { cracks: true });
  b.block(rect(73, 12, 1, 2), "low");
  b.block(rect(69, 15, 2, 1), "low");
  b.prop("barrel", 71.2, 10.8).prop("barrel", 65.8, 17.2);
  // A rifle left in the hut's corner.
  b.entity("item", 70.5, 11.5, 0, { item: "f2000" });
  b.waypoint(60, 16).waypoint(71, 12).waypoint(53, 10);
}

/** The old ruins: stumps of a colonnade and broken walls on cracked paving, a sniper's perch behind a parapet. */
function ruins(b: MapBuilder): void {
  const R = DISTRICTS.ruins; // x 100–117, y 32–49
  patch(b, 109, 41, 7.5, "paving", 620, (x, y) => b.isOpen(x, y), 1.1);
  b.flag(R, 4 /* cracks */, true, (x, y) => b.isOpen(x, y) && b.floorAt(x, y) === "paving");
  // Column stumps in two rows three apart, some fallen to low drums of stone.
  for (let k = 0; k < 4; k++) {
    for (const y of [38, 43]) {
      const x = 104 + k * 3;
      b.block(rect(x, y, 1, 1), (k + y) % 3 === 0 ? "low" : "wall", { cracks: true });
    }
  }
  // Broken walls: the north side stands, the east has fallen low.
  b.block(rect(102, 35, 7, 1), "wall", { cracks: true });
  b.block(rect(111, 35, 4, 1), "low");
  b.block(rect(116, 37, 1, 4), "low");
  b.block(rect(116, 43, 1, 3), "wall", { cracks: true });
  // The perch: a corner behind a low parapet, looking down the crossroads' road.
  b.block(rect(101, 47, 5, 1), "low");
  b.block(rect(101, 44, 1, 3), "low");
  // The perch's prize: an AWP.
  b.entity("item", 103.5, 45.5, 0, { item: "awp" });
  b.waypoint(107, 41).waypoint(113, 40).waypoint(103, 45);
}

/** Scattered cover in the open: sandbag arcs, crate piles, drums — never on a road, never crowding a wall. */
function cover(b: MapBuilder): void {
  const r = b.rng(630);
  const open = (x: number, y: number, rad: number) =>
    b.floorAt(Math.floor(x), Math.floor(y)) === "sand" && clearAround(b, x, y, rad) && !nearRoad(b, x, y, 2.5) && !onDistrict(x, y);
  const spots = scatter({ x0: 30, y0: 12, x1: 124, y1: 122 }, 26, 11, r, (x, y) => open(x, y, 3.2));
  spots.forEach((p, i) => {
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    switch (i % 4) {
      case 0: // a sandbag arc
        b.block(rect(x - 1, y, 3, 1), "low", { wall: "sandbag" });
        b.block(rect(x - 2, y - 1, 1, 2), "low", { wall: "sandbag" });
        break;
      case 1: // a crate pile
        b.block(rect(x, y, 2, 1), "low", { wall: "crate" });
        b.block(rect(x + 1, y + 1, 1, 1), "wall", { wall: "crate" });
        break;
      case 2: // drums
        b.prop("barrel", p.x, p.y).prop("barrel", p.x + 0.7, p.y + 0.4).prop("barrel", p.x + 0.2, p.y + 0.9);
        break;
      default: // a lone palm with loose stones
        b.prop("palm", p.x, p.y, { scale: 0.8 + r.range(0, 0.3) });
    }
  });
}

/**
 * Boulders strewn over the open sand: clumps of one to four rocks, low, the
 * odd one head-high — the desert's own cover, between the outcrops and along
 * the roads' verges (never on a road, never squeezing a passage).
 */
function boulders(b: MapBuilder): void {
  const r = b.rng(640);
  const nodes = b.roads.nodes;
  const free = (x: number, y: number) =>
    b.floorAt(Math.floor(x), Math.floor(y)) !== "paving" &&
    clearAround(b, x, y, 3.6) &&
    !nearRoad(b, x, y, 2.2) &&
    !onDistrict(x, y) &&
    nodes.every((n) => smath.hypot(n.x - x, n.y - y) > 7) &&
    b.props.every((q) => smath.hypot(q.x - x, q.y - y) > 2.6) &&
    b.entities.every((e) => smath.hypot(e.x - x, e.y - y) > 5);
  const spots = scatter({ x0: 8, y0: 8, x1: 186, y1: 122 }, 60, 7, r, free);
  const stone = { wall: "rock" } as const;
  for (const p of spots) {
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    b.block(rect(x, y, 1, 1), r.chance(0.3) ? "wall" : "low", stone);
    // One to three more rocks round it, touching it (no gaps a body could not pass).
    const around = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]] as const;
    const n = r.int(0, 4);
    for (let k = 0; k < n; k++) {
      const [dx, dy] = around[r.int(0, around.length)]!;
      b.block(rect(x + dx, y + dy, 1, 1), "low", stone);
    }
  }
  fillCracks(b, "rock");
}

/** Inside a district's rectangle (they dress themselves). */
function onDistrict(x: number, y: number): boolean {
  return Object.values(DISTRICTS).some((d) => d !== DISTRICTS.northDesert && d !== DISTRICTS.southDesert && x >= d.x0 - 2 && x < d.x1 + 2 && y >= d.y0 - 2 && y < d.y1 + 2);
}

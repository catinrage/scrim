/**
 * Old Town's streets, cut out of the houses (town.ts): the three lanes from
 * base to base — the Top and Bottom lanes stone setts with a paved kerb, the
 * Mid avenue asphalt with its dashed centre line, paved walks and the loop
 * it takes round the island in the central plaza —, the squares the pads
 * stand in, the alleys between the lanes and the little streets either side
 * of the plaza, and the stalls let into the house fronts. Laid in the west
 * half and mirrored (kit.ts `twin`); every lane stretch is an edge of the
 * road graph.
 */
import { TILE_FLAG } from "../../sim/map-types";
import { clearLanes, rect, road, type MapBuilder, type RoadOpts } from "../builder";
import { lowWall, stall, twin, twinProp } from "./kit";
import { ALLEYS_WEST, CENTRAL_PLAZA, CLOCK_STREETS, PADS, PAD_SIZE, PLAZA_ISLAND, PLAZA_LOOP, SPINE, SPINE_WIDTH, STREETS, mirrorX, type Stretch } from "./layout";

/** The lanes' streets: setts with a paved kerb, the avenue's asphalt with its walks. */
const SETTS: RoadOpts = { width: 8, floor: "stone", kind: "street", shoulder: { floor: "paving", width: 1 } };
const AVENUE: RoadOpts = { width: 10, floor: "asphalt", kind: "street", shoulder: { floor: "paving", width: 1 }, lanes: true };
/** The plaza's loop round the island (no centre line on a curve of the road). */
const LOOP: RoadOpts = { width: PLAZA_LOOP.width, floor: "asphalt", kind: "street" };
/** The base's spine: concrete. */
const SPINE_ROAD: RoadOpts = { width: SPINE_WIDTH, floor: "concrete", kind: "road" };

export function streets(b: MapBuilder): void {
  squares(b);
  alleys(b);
  plaza(b);
  lanes(b);
  island(b);
  pads(b);
  stalls(b);
}

/** The squares the pads stand in: paving, laid before the lanes so a lane's kerb runs on along a square's edge. */
function squares(b: MapBuilder): void {
  for (const p of PADS) if (p.square !== PLAZA_ISLAND) b.ground(p.square, "paving", { cracks: true });
}

/** The alleys: packed earth, rubble here and there, roofed where they pass under a house; their little squares paved. */
function alleys(b: MapBuilder): void {
  const rng = b.rng(21);
  for (const a of ALLEYS_WEST) {
    if (a.square) twin(a.square, (r) => void b.ground(r, "paving", { cracks: true }));
    for (const part of a.parts) twin(part, (r) => void b.ground(r, "earth"));
    for (const c of a.covered ?? []) twin(c, (r) => void b.cover(r));
    // Grit along the walls: the same tiles each side (the dice are thrown once for the pair).
    for (const part of a.parts) {
      b.each(part, (x, y) => {
        if (!rng.chance(0.18)) return;
        b.flag(rect(x, y, 1, 1), TILE_FLAG.Rubble);
        b.flag(rect(mirrorX(x + 1), y, 1, 1), TILE_FLAG.Rubble);
      });
    }
  }
  for (const r of CLOCK_STREETS) b.ground(r, "stone", { cracks: true });
}

/** The central plaza: brick, the avenue's loop laid over it next. */
function plaza(b: MapBuilder): void {
  b.ground(CENTRAL_PLAZA, "brick");
}

/** A node's name: the same point gives the same node, its mirror its own (the middle's points are one node). */
const nodeAt = (b: MapBuilder, x: number, y: number): string => {
  const name = `${x},${y}`;
  b.roadNode(name, x, y);
  return name;
};

function stretch(b: MapBuilder, s: Stretch, o: RoadOpts): void {
  const [ax, ay] = s.from;
  const [cx, cy] = s.to;
  road(b, nodeAt(b, ax, ay), nodeAt(b, cx, cy), o);
  // A stretch that is its own mirror (it crosses the middle) is laid once.
  if (mirrorX(ax) === cx && ay === cy) return;
  road(b, nodeAt(b, mirrorX(ax), ay), nodeAt(b, mirrorX(cx), cy), o);
}

/** The lanes, the base's spines, the plaza's loop. Minor roads first, so the bigger through a junction paves it. */
function lanes(b: MapBuilder): void {
  for (const s of SPINE) stretch(b, s, SPINE_ROAD);
  for (const s of STREETS.top.stretches) stretch(b, s, SETTS);
  for (const s of STREETS.bottom.stretches) stretch(b, s, SETTS);
  for (const s of STREETS.mid.stretches) stretch(b, s, AVENUE);
  const { x0, y0, x1, y1 } = PLAZA_LOOP;
  for (const s of [
    { from: [x0, y0], to: [x1, y0] },
    { from: [x0, y1], to: [x1, y1] },
    { from: [x0, y0], to: [x0, 60] },
    { from: [x0, 60], to: [x0, y1] },
  ] as const satisfies readonly Stretch[]) stretch(b, s, LOOP);
  // No centre line where the avenue meets the loop, nor where a spine meets it.
  clearLanes(b, x0, 60, 6);
  clearLanes(b, mirrorX(x0), 60, 6);
  clearLanes(b, SPINE[0]!.from[0], 60, 5);
  clearLanes(b, mirrorX(SPINE[0]!.from[0]), 60, 5);
}

/** The island the loop goes round: paving inside a planter's kerb, a palm at each corner, the centre pad on it. */
function island(b: MapBuilder): void {
  const r = PLAZA_ISLAND;
  b.ground(r, "paving");
  // Grass in the island's corners, behind a low kerb; the middle and the ways onto it left open.
  for (const [x, y] of [[r.x0, r.y0], [r.x1 - 2, r.y0], [r.x0, r.y1 - 2], [r.x1 - 2, r.y1 - 2]] as const) {
    b.ground(rect(x, y, 2, 2), "grass");
    b.prop("palm", x + 1, y + 1, { scale: 1.1 });
  }
}

/**
 * The pads: a platform of concrete, a yellow line round it, a white tick in each corner and a cross at its middle —
 * read from high above as a place to take. Chest-high bollards stand off its corners (where its square has room).
 */
function pads(b: MapBuilder): void {
  const half = PAD_SIZE / 2;
  for (const p of PADS) {
    const r = { x0: p.x - half, y0: p.y - half, x1: p.x + half, y1: p.y + half };
    b.ground(r, "concrete");
    b.flag(r, TILE_FLAG.Bay);
    b.flag(rect(p.x - 1, p.y, 2, 1), TILE_FLAG.Paint);
    b.flag(rect(p.x, p.y - 1, 1, 2), TILE_FLAG.Paint);
    if (p.square === PLAZA_ISLAND || p.order === 2) continue;
    // Bollards off the corners of a pad in a square of its own (laid with their mirrors).
    for (const [x, y] of [[r.x0 - 2, r.y0 - 1], [r.x1 + 1, r.y0 - 1], [r.x0 - 2, r.y1], [r.x1 + 1, r.y1]] as const) {
      if (x >= p.square.x0 + 1 && x < p.square.x1 - 1 && y >= p.square.y0 + 1 && y < p.square.y1 - 1) lowWall(b, rect(x, y, 1, 1), "concrete");
    }
  }
}

/** Stalls let into the house fronts along the Top and Bottom lanes (the avenue's fronts stay plain behind its palms). */
function stalls(b: MapBuilder): void {
  stall(b, rect(41, 20, 4, 1), "s", [0]);
  stall(b, rect(56, 31, 5, 1), "n", [1, 4]);
  stall(b, rect(81, 12, 5, 1), "s", [3]);
  stall(b, rect(56, 88, 5, 1), "s", [0, 3]);
  stall(b, rect(40, 99, 4, 1), "n", [2]);
  stall(b, rect(84, 107, 5, 1), "n", [1]);
  // Palms on the avenue's walks, between its lamps (lights.ts), both sides.
  for (const x of [44, 56, 72, 84]) {
    twinProp(b, "palm", x + 0.5, 54.5, { scale: 0.9 });
    twinProp(b, "palm", x + 6.5, 65.5, { scale: 0.9 });
  }
}

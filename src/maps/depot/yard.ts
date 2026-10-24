/**
 * The Depot's ground and what stands on it in the open (the buildings are
 * buildings.ts): the street, the alley and the neighbours' roofs, the perimeter —
 * concrete slabs, a corrugated fence along the alley with a sheet missing,
 * the gate —, the yard's surfaces (gravel, the dock's concrete apron, the
 * asphalt drive, the office's paved forecourt with its painted bays) and
 * its cover: shipping containers, crate stacks, drums and palms. A container
 * is a wall-height block of corrugated steel — it hides a body from a guard
 * and from a lamp behind it —, two stacked are tall: they throw the long
 * shadows.
 */
import { TILE_FLAG } from "../../sim/map-types";
import { parkingBay, rect, wallRing, type MapBuilder } from "../builder";
import { BLOCKS, CHAIN_LINK, DEPOT_SIZE, EAST_GATE, FENCE, GATE } from "./layout";

/** The block the depot stands on: the neighbours' walls and roofs, the street, the alley down the west side. */
export function surroundings(b: MapBuilder): void {
  const { w, h } = DEPOT_SIZE;
  b.ring(rect(0, 0, w, h), "tall", { wall: "sandstone", trim: true });
  // The houses across the street: a row of flat roofs, a dome and vents on them.
  b.block(rect(0, 46, w, 2), "tall", { wall: "plaster", trim: true });
  b.block(rect(16, 46, 11, 2), "tall", { wall: "sandstone", trim: true });
  b.block(rect(41, 46, 8, 2), "tall", { wall: "sandstone", trim: true, cracks: true });
  b.block(rect(70, 46, 12, 2), "tall", { wall: "sandstone", trim: true });
  b.block(rect(98, 46, 9, 2), "tall", { wall: "sandstone", trim: true, cracks: true });
  b.prop("dome", 9, 47, { scale: 1.1 }).prop("vent", 23.5, 46.5).prop("vent", 36.5, 46.5).prop("dome", 53, 47, { scale: 1.2 });
  b.prop("dome", 76, 47, { scale: 1.0 }).prop("vent", 89.5, 46.5).prop("dome", 102, 47, { scale: 0.9 }).prop("vent", 116.5, 46.5);
  // The street: a sidewalk under the depot's wall, four lanes of asphalt with their centre line.
  const s = BLOCKS.street;
  b.ground(rect(s.x0, s.y0, s.x1 - s.x0, 1), "paving", { cracks: true });
  b.ground(rect(s.x0, s.y0 + 1, s.x1 - s.x0, 4), "asphalt");
  b.flag(rect(s.x0, s.y0 + 2, s.x1 - s.x0, 2), TILE_FLAG.Lane);
  // The alley down the west side is bare earth, littered here and there.
  for (const [x, y, lw, lh] of [[1, 14, 3, 4], [1, 31, 3, 3]] as const) b.flag(rect(x, y, lw, lh), TILE_FLAG.Rubble);
  // No lane runs round the block (the owner, 2026-10-24: a path round the whole map made the heist too easy): the
  // neighbours' roofs come up to the depot's wall behind it and along its east side, and over the alley's head. The lot
  // is the depot's own, reached through its steel doors.
  const a = BLOCKS.alley;
  const lot = BLOCKS.lot;
  const er = BLOCKS.eastRoofs;
  b.block(rect(1, 1, 20, 3), "tall", { wall: "plaster", trim: true });
  b.block(rect(21, 1, 15, 3), "tall", { wall: "sandstone", trim: true, cracks: true });
  b.block(rect(36, 1, lot.x0 - 36, 3), "tall", { wall: "plaster", trim: true });
  b.block(rect(lot.x1, 1, 30, 3), "tall", { wall: "sandstone", trim: true });
  b.block(rect(lot.x1 + 30, 1, w - 1 - lot.x1 - 30, 3), "tall", { wall: "plaster", trim: true, cracks: true });
  b.block(rect(a.x0, 4, a.x1 - a.x0, a.y0 - 4), "tall", { wall: "sandstone", trim: true });
  b.block(rect(er.x0, er.y0, er.x1 - er.x0, 18), "tall", { wall: "sandstone", trim: true });
  b.block(rect(er.x0, er.y0 + 18, er.x1 - er.x0, er.y1 - er.y0 - 18), "tall", { wall: "plaster", trim: true, cracks: true });
  b.prop("vent", 6.5, 2.5).prop("dome", 15, 2, { scale: 0.9 }).prop("vent", 27.5, 2.5).prop("dome", 44, 2, { scale: 1.1 }).prop("vent", 50.5, 1.5);
  b.prop("vent", 70.5, 2.5).prop("dome", 84, 2, { scale: 1.0 }).prop("vent", 99.5, 1.5).prop("dome", 112, 2, { scale: 1.15 });
  b.prop("vent", 125.5, 14.5).prop("dome", 125.5, 29, { scale: 1.0 }).prop("vent", 125.5, 37.5);
}

/**
 * The perimeter: tall concrete slabs round both yards, a gate in the south wall of each, the fence along the alley, the
 * chain-link along the street in the east yard, the lot cut out of the north side; the wall between the two yards.
 */
export function perimeter(b: MapBuilder): void {
  const R = BLOCKS.wall;
  const gates = [GATE, EAST_GATE].map((g) => ({ side: "s" as const, at: g.x, width: g.width, floor: "asphalt" as const }));
  wallRing(b, R, { height: "tall", wall: "concrete", gates });
  b.ground({ x0: R.x0 + 1, y0: R.y0 + 1, x1: R.x1 - 1, y1: R.y1 - 1 }, "gravel");
  // The lot takes a bite of the north side; the wall steps round it (the office's own walls close most of its south side).
  const lot = BLOCKS.lot;
  b.ground(lot, "gravel");
  b.block(rect(lot.x0 - 1, R.y0, 1, lot.y1 - R.y0), "tall", { wall: "concrete" });
  b.block(rect(lot.x1, R.y0, 1, lot.y1 - R.y0 + 1), "tall", { wall: "concrete" });
  b.block(rect(BLOCKS.office.x1, lot.y1, lot.x1 - BLOCKS.office.x1, 1), "tall", { wall: "concrete" });
  // Between the yards: the old east wall, a door in it (fixtures.ts) and a gap knocked through it further south.
  b.block(BLOCKS.divider, "tall", { wall: "concrete" });
  b.ground(rect(BLOCKS.divider.x0, 32, 1, 3), "gravel", { rubble: true });
  // The chain-link along the street: wall high, one cut in it.
  b.block(rect(CHAIN_LINK.x0, CHAIN_LINK.y, CHAIN_LINK.x1 - CHAIN_LINK.x0, 1), "wall", { wall: "metal" });
  b.ground(rect(CHAIN_LINK.cut, CHAIN_LINK.y, 1, 1), "earth", { rubble: true });
  // The fence: corrugated sheet, wall high; one sheet gone (the quiet way in), two bent down.
  b.block(rect(FENCE.x, FENCE.y0, 1, FENCE.y1 - FENCE.y0), "wall", { wall: "metal" });
  b.ground(rect(FENCE.x, FENCE.gap, 1, 1), "earth", { rubble: true });
  b.block(rect(FENCE.x, FENCE.low[0], 1, FENCE.low.length), "low", { wall: "metal" });
  // Concrete stops inside the gateway's jambs.
  b.block(rect(GATE.x - 1, GATE.y - 1, 1, 1), "low", { wall: "concrete" });
  b.block(rect(GATE.x + GATE.width, GATE.y - 1, 1, 1), "low", { wall: "concrete" });
  b.block(rect(EAST_GATE.x - 1, EAST_GATE.y - 1, 1, 1), "low", { wall: "concrete" });
  b.block(rect(EAST_GATE.x + EAST_GATE.width, EAST_GATE.y - 1, 1, 1), "low", { wall: "concrete" });
}

/** The yard's surfaces: what tells the dock from the drive from the office's forecourt at a glance. */
export function surfaces(b: MapBuilder): void {
  const back = BLOCKS.backStrip;
  b.ground(back, "earth");
  b.ground(BLOCKS.westStrip, "earth");
  for (const [x, w] of [[12, 5], [33, 4], [47, 3]] as const) b.flag(rect(x, back.y0, w, back.y1 - back.y0), TILE_FLAG.Rubble);
  b.ground(BLOCKS.apron, "concrete");
  b.ground(BLOCKS.passage, "concrete");
  b.flag(rect(9, 27, 8, 3), TILE_FLAG.Cracks);
  // The drive from the street through the gate, its centre line.
  b.ground(BLOCKS.drive, "asphalt");
  b.flag(rect(31, 28, 2, 12), TILE_FLAG.Lane);
  // The office's forecourt: pale slabs from its front wall out to the lamp post, three parking bays painted on them.
  b.ground(BLOCKS.forecourt, "paving");
  b.flag(rect(52, 27, 5, 3), TILE_FLAG.Cracks);
  for (const x of [43, 47, 51]) parkingBay(b, rect(x, 22, 3, 5));
  // Beds of earth where the palms stand.
  for (const [x, y] of [[35, 21], [39, 31], [5, 37], [26, 37], [57, 33], [57, 20]] as const) b.paint(rect(x, y, 2, 2), "earth");
}

/** Cover in the yard and behind the buildings. */
export function cover(b: MapBuilder): void {
  const container = (x: number, y: number, w: number, h: number, stacked = false): void => void b.block(rect(x, y, w, h), stacked ? "tall" : "wall", { wall: "metal" });
  const crates = (x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "wall", { wall: "crate" });
  const pallet = (x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "low", { wall: "crate" });
  // South of the apron: three containers between the dock's floodlight and the south wall — the dark lane is behind them.
  container(9, 33, 5, 2);
  container(16, 34, 5, 2, true);
  container(23, 32, 2, 5);
  // On the apron: what came off the last lorry.
  crates(11, 24, 2, 1);
  pallet(13, 24);
  pallet(11, 25);
  pallet(22, 27, 2, 1);
  pallet(23, 28);
  b.prop("barrel", 14.6, 24.7).prop("barrel", 15.3, 25.4).prop("barrel", 24.5, 24.6);
  // At the passage's mouth, against the warehouse.
  crates(28, 21, 1, 2);
  pallet(28, 20);
  // One parked in the forecourt's last bay, a bay from the lamp post: its shadow lies across the slabs to the east wall.
  container(51, 22, 3, 5);
  // East of the hut, along the south wall: two containers, the lane behind the second out of the lamp post's light.
  container(44, 38, 5, 2);
  container(51, 36, 5, 2);
  // Between the hut and the forecourt.
  crates(43, 32);
  pallet(44, 32);
  pallet(43, 33);
  b.prop("barrel", 46.4, 33.6).prop("barrel", 56.4, 30.5).prop("barrel", 57.2, 31.1);
  // The back strip: skips against the walls — somewhere to stand when a light comes down it.
  container(14, 5, 2, 1);
  container(24, 8, 2, 1);
  container(37, 5, 2, 1);
  container(48, 5, 2, 1);
  crates(31, 5);
  pallet(32, 5);
  b.prop("barrel", 6.5, 5.6).prop("barrel", 19.4, 8.5).prop("barrel", 41.5, 5.5);
}

/** Palms, in the yard's beds and out in the alley; drums and a crate in the lot. */
export function plants(b: MapBuilder): void {
  // In the yard.
  b.prop("palm", 36, 22, { scale: 1.0 }).prop("palm", 40, 32, { scale: 0.9 }).prop("palm", 6.1, 38, { scale: 1.05 });
  b.prop("palm", 27, 38.1, { scale: 0.95 }).prop("palm", 57.9, 34, { scale: 1.0 }).prop("palm", 57.8, 20.9, { scale: 0.9 });
  // In the alley.
  b.prop("palm", 2.0, 11.4, { scale: 1.0 }).prop("palm", 1.8, 28.6, { scale: 0.9 }).prop("palm", 2.2, 36.4, { scale: 0.95 });
  // The lot: a palm in its corner, what somebody left behind.
  b.prop("palm", 61.6, 7.4, { scale: 1.05 });
  b.block(rect(55, 1, 1, 1), "low", { wall: "crate" });
  b.prop("barrel", 56.5, 1.5).prop("barrel", 62.4, 1.6);
  b.prop("barrel", 1.6, 20.4).prop("barrel", 2.3, 39.5);
}

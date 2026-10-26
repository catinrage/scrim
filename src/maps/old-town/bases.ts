/**
 * Old Town's two bases (the west's authored, the east its mirror): a yard of
 * packed earth behind a wall of HESCO two tiles thick, the lanes coming in through
 * its gates (their streets, laid after, cut them: streets.ts), steel posts
 * either side of each gate; the spine, the asphalt road down the yard from
 * the Top lane to the Bottom past the HQ; the HQ's apron at the back of the
 * yard, where the avenue ends; and the build grids, the open blocks between
 * the roads, concrete with a yellow line round each (laid last: `grids`),
 * grass verges where a grid stops short of a road. The side's spawns stand
 * on the spine either side of the HQ.
 */
import { TILE_FLAG } from "../../sim/map-types";
import { rect, type MapBuilder, type Rect } from "../builder";
import { EAST, twin, WEST } from "./kit";
import { BASE_YARD, FRONT_WALL, GRIDS_WEST, HQ_APRON, OLD_TOWN_SIZE, SIDES, SPAWNS_WEST, STREETS } from "./layout";

/** The rows the lanes come through the front wall on (their kerbs' outer edges): where the gates are. */
const GATE_ROWS: readonly (readonly [number, number])[] = [STREETS.top, STREETS.mid, STREETS.bottom].map((s) => {
  const y = s.stretches[0]!.from[1];
  const half = s.width / 2 + 1;
  return [y - half, y + half] as const;
});

/** The yard, its walls, and the HQ's apron (before the streets: their bands cut the gates). */
export function bases(b: MapBuilder): void {
  const { h } = OLD_TOWN_SIZE;
  twin(BASE_YARD, (r) => void b.ground(r, "earth"));
  // The base's own walls behind and beside it: concrete, a house high (the map's edge), not the town's sandstone.
  twin(rect(0, 0, FRONT_WALL.x0, BASE_YARD.y0), (r) => void b.block(r, "tall", { wall: "concrete", roof: "concrete", trim: true }));
  twin(rect(0, BASE_YARD.y1, FRONT_WALL.x0, h - BASE_YARD.y1), (r) => void b.block(r, "tall", { wall: "concrete", roof: "concrete", trim: true }));
  twin(rect(0, 0, BASE_YARD.x0, h), (r) => void b.block(r, "tall", { wall: "concrete", roof: "concrete", trim: true }));
  // The front: HESCO, a wall high, from the map's edge wall to the other.
  twin({ ...FRONT_WALL, y0: 0, y1: h }, (r) => void b.block(r, "wall", { wall: "sandbag", roof: "earth" }));
  twin(HQ_APRON, (r) => void b.ground(r, "concrete"));
}

/** After the streets: the gate posts, the grids, the verges, the apron's line, the spawns. */
export function grids(b: MapBuilder): void {
  for (const [y0, y1] of GATE_ROWS) {
    // A steel post either side of the gate, on the wall's line.
    twin(rect(FRONT_WALL.x0, y0 - 1, FRONT_WALL.x1 - FRONT_WALL.x0, 1), (r) => void b.block(r, "tall", { wall: "metal", roof: "metal" }));
    twin(rect(FRONT_WALL.x0, y1, FRONT_WALL.x1 - FRONT_WALL.x0, 1), (r) => void b.block(r, "tall", { wall: "metal", roof: "metal" }));
  }
  // Grass on the yard's earth where it is left between a grid and a road (a verge a tile or two wide).
  for (const g of GRIDS_WEST) twin(grow(g, 2), (r) => void b.paint(r, "grass", (x, y) => b.floorAt(x, y) === "earth"));
  for (const g of GRIDS_WEST) {
    twin(g, (r) => {
      b.ground(r, "concrete");
      b.flag(r, TILE_FLAG.Bay);
    });
  }
  // The HQ's apron: a yellow line round it, a white square painted where the HQ stands.
  twin(HQ_APRON, (r) => {
    b.flag(r, TILE_FLAG.Bay);
    const cx = (r.x0 + r.x1 - 1) / 2;
    b.flag(rect(Math.floor(cx) - 4, 56, 9, 1), TILE_FLAG.Paint);
    b.flag(rect(Math.floor(cx) - 4, 64, 9, 1), TILE_FLAG.Paint);
  });
  for (const [x, y] of SPAWNS_WEST) {
    b.spawn(SIDES.west, x, y, EAST);
    b.spawn(SIDES.east, OLD_TOWN_SIZE.w - 1 - x, y, WEST);
  }
}

/** A rectangle grown by `d` tiles each way. */
const grow = (r: Rect, d: number): Rect => ({ x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d });

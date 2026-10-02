/**
 * Dust Strike's small shapes, shared by its modules: the steps that tell a
 * change of level, the crates, sills and leaves its cover is made of, a
 * market stall, the compass.
 */
import type { FloorName, SolidName } from "../../sim/map-types";
import { patch, rect, type MapBuilder, type Rect } from "../builder";

export const EAST = 0;
export const SOUTH = Math.PI / 2;
export const WEST = Math.PI;
export const NORTH = -Math.PI / 2;

/**
 * A flight of steps on `r`: courses a tile deep, pale slab and dark sett in
 * turn along the climb (`along` the axis walked), so a change of level reads
 * from above without a height of its own.
 */
export function steps(b: MapBuilder, r: Rect, along: "x" | "y", covered = false): void {
  b.each(r, (x, y) => {
    const course = along === "x" ? x : y;
    b.ground(rect(x, y, 1, 1), course % 2 === 0 ? "paving" : "stone", { covered, cracks: true });
  });
}

/**
 * A track worn into sand: packed earth along the line through `points`
 * (tile coordinates), about `width` tiles across, its edges ragged — where
 * feet and carts go, so the way through a yard reads from above.
 */
export function track(b: MapBuilder, points: readonly (readonly [number, number])[], width: number, salt: number): void {
  const sandy = (x: number, y: number): boolean => b.floorAt(x, y) === "sand" && !b.isCovered(x, y);
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, ay] = points[k]!;
    const [bx, by] = points[k + 1]!;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
    for (let s = 0; s <= n; s++) patch(b, ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n, width / 2, "earth", salt + k, sandy);
  }
}

/** A stack of crates, a wall high (it hides a body, stops a round). */
export const crates = (b: MapBuilder, x: number, y: number, w = 1, h = 1, covered = false): void => void b.block(rect(x, y, w, h), "wall", { wall: "crate", covered });

/** A crate or two, chest high: cover for whoever crouches, a round and an eye go over. */
export const pallet = (b: MapBuilder, x: number, y: number, w = 1, h = 1, covered = false): void => void b.block(rect(x, y, w, h), "low", { wall: "crate", covered });

/** A low wall of the town's stone (a planter's edge, a broken wall, a rail). */
export const lowWall = (b: MapBuilder, x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "low", { wall: "sandstone", trim: true });

/** A line of sandbags. */
export const sandbags = (b: MapBuilder, x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "low", { wall: "sandbag" });

/** A steel door's leaf folded back against its wall (sheet steel, a wall high). */
export const leaf = (b: MapBuilder, x: number, y: number, w = 1, h = 1): void => void b.block(rect(x, y, w, h), "wall", { wall: "metal" });

/** A wall of the town's masonry over `r` (a gate's wall, a party wall), whatever houses stood there. */
export const masonry = (b: MapBuilder, r: Rect, height: SolidName = "tall"): void => void b.block(r, height, { wall: "sandstone", trim: true });

/** How far toward its back wall a stall's drum stands from its tile's middle (m): clear of the wall, out of the walk. */
const GOODS_BACK = 0.15;
/** Which way a stall's back wall is, by the side it is open to. */
const BACK: Readonly<Record<"n" | "s" | "w" | "e", readonly [number, number]>> = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] };

/**
 * A market stall: a recess a tile deep in a house front (`r`: a run of tiles
 * one deep, open toward `open`), roofed, a striped awning over each tile
 * sloping to the street, a drum left on some of them (`goods`: offsets along
 * the run), a lantern under its middle.
 */
export function stall(b: MapBuilder, r: Rect, floor: FloorName, open: "n" | "s" | "w" | "e", goods: readonly number[] = [], lantern = true): void {
  b.ground(r, floor, { covered: true });
  const alongX = open === "n" || open === "s";
  const n = alongX ? r.x1 - r.x0 : r.y1 - r.y0;
  const back = BACK[open];
  const at = (k: number): readonly [number, number] => [(alongX ? r.x0 + k : r.x0) + 0.5, (alongX ? r.y0 : r.y0 + k) + 0.5];
  for (let k = 0; k < n; k++) {
    const [x, y] = at(k);
    b.prop("awning", x, y);
    if (goods.includes(k)) b.prop("barrel", x + back[0] * GOODS_BACK, y + back[1] * GOODS_BACK);
  }
  if (!lantern) return;
  // Over the free tile nearest the run's middle.
  const free = [...Array(n).keys()].filter((k) => !goods.includes(k)).sort((p, q) => Math.abs(p - (n - 1) / 2) - Math.abs(q - (n - 1) / 2));
  const [x, y] = at(free[0] ?? 0);
  b.prop("lantern", x, y);
}

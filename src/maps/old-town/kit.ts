/**
 * Old Town's small shapes and its mirror: whatever the plan lays in the west
 * half, `twin` lays again mirrored across the middle, so the two sides play
 * the same ground. A rectangle that is its own mirror (one across the
 * middle) is laid once.
 */
import type { PropSpec } from "../../sim/map-types";
import { rect, type MapBuilder, type Rect } from "../builder";
import { mirrorAngle, mirrorRect, mirrorX } from "./layout";

export const EAST = 0;
export const SOUTH = Math.PI / 2;
export const WEST = Math.PI;
export const NORTH = -Math.PI / 2;

/** Do `fn` on `r` and on its mirror (once when `r` is its own). */
export function twin(r: Rect, fn: (r: Rect, east: boolean) => void): void {
  fn(r, false);
  const m = mirrorRect(r);
  if (m.x0 !== r.x0) fn(m, true);
}

/** A prop at (x, y) and its mirror (its `rot` mirrored too). */
export function twinProp(b: MapBuilder, prop: PropSpec["prop"], x: number, y: number, opts: Omit<PropSpec, "prop" | "x" | "y"> = {}): void {
  b.prop(prop, x, y, opts);
  if (mirrorX(x) === x) return;
  b.prop(prop, mirrorX(x), y, opts.rot === undefined ? opts : { ...opts, rot: mirrorAngle(opts.rot) });
}

/** A low wall of the town's stone (a planter's edge, a bollard), and its mirror. */
export const lowWall = (b: MapBuilder, r: Rect, wall: "sandstone" | "concrete" | "plaster" = "sandstone"): void => twin(r, (m) => void b.block(m, "low", { wall, trim: true }));

/** A crate or two, chest high, and its mirror. */
export const pallet = (b: MapBuilder, x: number, y: number, w = 1, h = 1): void => twin(rect(x, y, w, h), (m) => void b.block(m, "low", { wall: "crate" }));

/** Sandbags, chest high, and their mirror. */
export const sandbags = (b: MapBuilder, r: Rect): void => twin(r, (m) => void b.block(m, "low", { wall: "sandbag" }));

/** How far toward its back wall a stall's drum stands from its tile's middle (m). */
const GOODS_BACK = 0.15;
const BACK: Readonly<Record<"n" | "s", readonly [number, number]>> = { n: [0, 1], s: [0, -1] };

/**
 * A market stall, and its mirror: a recess a tile deep in a house front along a lane (`r`: a run of tiles one deep,
 * open toward `open`), roofed, a striped awning over each tile, a drum on some (`goods`: offsets along the run), a
 * lantern under the middle.
 */
export function stall(b: MapBuilder, r: Rect, open: "n" | "s", goods: readonly number[] = []): void {
  twin(r, (m, east) => {
    b.ground(m, "paving", { covered: true });
    const n = m.x1 - m.x0;
    const back = BACK[open];
    const goodsHere = east ? goods.map((k) => n - 1 - k) : goods;
    for (let k = 0; k < n; k++) {
      const x = m.x0 + k + 0.5;
      const y = m.y0 + 0.5;
      b.prop("awning", x, y);
      if (goodsHere.includes(k)) b.prop("barrel", x + back[0] * GOODS_BACK, y + back[1] * GOODS_BACK);
    }
    const free = [...Array(n).keys()].filter((k) => !goodsHere.includes(k)).sort((p, q) => Math.abs(p - (n - 1) / 2) - Math.abs(q - (n - 1) / 2));
    b.prop("lantern", m.x0 + (free[0] ?? 0) + 0.5, m.y0 + 0.5);
  });
}

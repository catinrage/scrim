/**
 * The buildings' words for the model atlas (P7b's parts: client/looks/model-parts.ts; the vehicles' `rod` and `slab`),
 * life size in a building's frame — the origin on the floor under its box's centre, x along its facing, y to its
 * right, z up (m):
 *
 *  - `post`: a pole standing at (x, y) from one height to another (a mast, a tent pole, a stake).
 *  - `turned`: a box lying at a point, turned as it fell (a crate knocked askew, a lamp head in the dirt).
 *  - `siteModel`: what lies round any site — a stake at each corner of its footprint, tape strung between them, and
 *    where there is room the builder's things: a toolbox, a stack of planks.
 */
import { box, P, type BoxOpts } from "../model-parts";
import type { MaterialId, ModelDef, PartDef, Point3, Turn } from "../model-types";
import { rod } from "../vehicles/model-kit";

export { rod, slab } from "../vehicles/model-kit";

/** A pole of radius `r` standing at (x, y) from `z0` to `z1`. */
export const post = (x: number, y: number, z0: number, z1: number, r: number, mat: MaterialId): PartDef => rod(P(x, y, z0), P(x, y, z1), r, mat);

/** A box of half sizes (`l`, `w`, `h`) with its centre at `at`, turned by `turn`. */
export function turned(at: Point3, l: number, w: number, h: number, mat: MaterialId, turn: Partial<Turn>, o: Partial<BoxOpts> = {}): PartDef {
  return { ...box(-l, l, { mat, w, h, bevel: 0.015, ...o, turn }), at };
}

/** How tall a site's stakes stand and where its tape runs (m). */
const STAKE = { height: 0.46, tape: 0.38, inset: 0.03 } as const;
/** The tape: its half width as it is seen from above, and its half height (m). */
const TAPE = { w: 0.014, h: 0.02 } as const;
/** A footprint this long and wide has room for the builder's things inside its tape. */
const ROOMY = 1.5;

/** The site of a footprint `length` × `width` (m): its stakes, its tape, and the builder's things where they fit. */
export function siteModel(id: string, length: number, width: number): ModelDef {
  const hl = length / 2 - STAKE.inset;
  const hw = width / 2 - STAKE.inset;
  const parts: PartDef[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) parts.push(post(sx * hl, sy * hw, 0, STAKE.height, 0.026, "birch"));
  // The tape: along the long sides, and across the ends.
  for (const sy of [-1, 1]) parts.push(box(-hl, hl, { mat: "paint-yellow", w: TAPE.w, y: sy * hw, h: TAPE.h, z: STAKE.tape }));
  for (const sx of [-1, 1]) parts.push({ ...box(-hw, hw, { mat: "paint-yellow", w: TAPE.w, h: TAPE.h, turn: { yaw: Math.PI / 2 } }), at: P(sx * hl, 0, STAKE.tape) });
  if (length >= ROOMY && width >= ROOMY) {
    // A toolbox, its lid's handle; three planks stacked beside it, the top one askew.
    const tx = -hl + 0.42;
    const ty = hw - 0.3;
    parts.push(box(tx - 0.2, tx + 0.2, { mat: "paint-red", w: 0.1, y: ty, h: 0.09, z: 0.09, bevel: 0.015 }));
    parts.push(box(tx - 0.11, tx + 0.11, { mat: "steel", w: 0.012, y: ty, h: 0.012, z: 0.195, bevel: 0.006 }));
    parts.push(box(tx + 0.35, tx + 1.45, { mat: "wood", w: 0.075, y: ty - 0.02, h: 0.018, z: 0.02, bevel: 0.006 }));
    parts.push(box(tx + 0.4, tx + 1.5, { mat: "birch", w: 0.075, y: ty + 0.04, h: 0.018, z: 0.056, bevel: 0.006 }));
    parts.push(turned(P(tx + 0.95, ty - 0.01, 0.092), 0.55, 0.075, 0.018, "wood", { yaw: 0.14 }, { bevel: 0.006 }));
  }
  return { id, parts };
}

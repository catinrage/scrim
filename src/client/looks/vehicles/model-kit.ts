/**
 * The vehicles' words for the model atlas (P7b's parts: client/looks/model-parts.ts), life size: a hull's model
 * frame has its origin on the floor under the hull's centre, x forward, y to its right, z up (m).
 *
 *  - `slab`: a plate from one point to another in the xz plane (a windscreen leaning back, a sloped hood's front).
 *  - `wheel`: a tyre (a solid tube turned across the hull) with its rim and tread (DETAIL tread: lugs on its face,
 *    the steel rim and hub on its sides), turning with the wheel (anim "wheel") — steering too at the front ("steer").
 *  - `rod`: a tube from one point to another (a bull bar's tubes, an antenna, a roll bar).
 */
import { tube, box, P, type BoxOpts } from "../model-parts";
import type { MaterialId, PartDef, Point3 } from "../model-types";

/** A plate `w` wide either side of y (half width), `h` half thick, from `a` to `b` (their x and z; y their mean). */
export function slab(a: Point3, b: Point3, w: number, h: number, mat: MaterialId, o: Partial<BoxOpts> = {}): PartDef {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) / 2;
  const pitch = Math.atan2(dz, dx);
  return { ...box(-len, len, { mat, w, h, bevel: 0.02, ...o, turn: { pitch } }), at: P((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2) };
}

/** A tube of radius `r` from `a` to `b`. */
export function rod(a: Point3, b: Point3, r: number, mat: MaterialId): PartDef {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz) / 2;
  const yaw = Math.atan2(dy, dx);
  const pitch = Math.atan2(dz, Math.hypot(dx, dy));
  return { ...tube(-len, len, { mat, r, solid: true, bevel: Math.min(0.01, r * 0.4), turn: { yaw, pitch } }), at: P((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2) };
}

/** A tyre at (x, y) of radius `r` and half width `hw`, `n` lugs round it: steered at the front. */
export function wheel(x: number, y: number, r: number, hw: number, steered: boolean, n = 18): PartDef {
  return tube(x - hw, x + hw, { mat: "rubber", r, z: r, y, solid: true, bevel: Math.min(0.07, hw * 0.45), turn: { yaw: Math.PI / 2 }, anim: steered ? "steer" : "wheel", detail: "tread", n });
}

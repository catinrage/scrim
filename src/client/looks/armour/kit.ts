/**
 * The armourer's words for the model atlas (P7b's parts: client/looks/model-parts.ts), in a joint's frame (body space,
 * m: client/rig/armour-frames.ts — the chest's: x out of the chest, y right, z up the spine, its origin the chest's
 * centre, the torso an ellipsoid of about 0.17 × 0.26 × 0.28 round (0, 0, 0.02)):
 *
 *  - `seg`: a strap, a plate or a bar from one point to another, its width across and its thickness up (a box turned
 *    along the line, never rolled: its width lies level across it);
 *  - `strap`: a run of `seg`s through points (a shoulder strap over the trapezius, a cord);
 *  - `shell`: an ellipsoid at a point (a plate's curve, a pad, a dome);
 *  - `spike`: a cone from a point out along a direction (a thorn, an antenna);
 *  - `pouch`: an upright pouch with its flap (a magazine's, a radio's, a grenade's).
 */
import { ball, box, P, tube, type BoxOpts } from "../model-parts";
import type { Detail, MaterialId, PartDef, Point3, Turn } from "../model-types";

export { P };

/** A part's options beyond its shape: its material, a pattern, a bevel, a corner radius. */
export interface SegOpts {
  readonly mat: MaterialId;
  readonly w: number;
  readonly h: number;
  readonly w1?: number;
  readonly round?: number;
  readonly bevel?: number;
  readonly detail?: Detail;
  readonly n?: number;
  /** Turned about its own length (rad): a plate tipped to lie on a slope across it. */
  readonly roll?: number;
  readonly anim?: BoxOpts["anim"];
}

/** A box from `a` to `b`, `w` half wide across and `h` half thick. */
export function seg(a: Point3, b: Point3, o: SegOpts): PartDef {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz) / 2;
  const yaw = Math.atan2(dy, dx);
  const pitch = Math.atan2(dz, Math.hypot(dx, dy));
  const turn: Partial<Turn> = { yaw, pitch, roll: o.roll ?? 0 };
  return { ...box(-len, len, { mat: o.mat, w: o.w, w1: o.w1, h: o.h, round: o.round, bevel: o.bevel ?? Math.min(0.006, o.h * 0.8), detail: o.detail, n: o.n, anim: o.anim, turn }), at: P((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2) };
}

/** `seg`s through the points in turn. */
export function strap(points: readonly Point3[], o: SegOpts): PartDef[] {
  const out: PartDef[] = [];
  for (let i = 1; i < points.length; i++) out.push(seg(points[i - 1]!, points[i]!, o));
  return out;
}

/** An ellipsoid at `at` (radii along x, y, z), turned. */
export function shell(at: Point3, r: Point3, mat: MaterialId, turn?: Partial<Turn>, detail?: Detail, n?: number): PartDef {
  return ball(at, { mat, r: r.x, ry: r.y, rz: r.z, turn, detail, n });
}

/** A cone from `at` out along (dx, dy, dz) for `len` m, `r` round at its foot, tapering to a point. */
export function spike(at: Point3, d: Point3, len: number, r: number, mat: MaterialId = "steel"): PartDef {
  const l = Math.hypot(d.x, d.y, d.z) || 1;
  const ux = d.x / l;
  const uy = d.y / l;
  const uz = d.z / l;
  const yaw = Math.atan2(uy, ux);
  const pitch = Math.atan2(uz, Math.hypot(ux, uy));
  return { ...tube(-len / 2, len / 2, { mat, r, r1: r * 0.08, solid: true, bevel: r * 0.3, turn: { yaw, pitch } }), at: P(at.x + (ux * len) / 2, at.y + (uy * len) / 2, at.z + (uz * len) / 2) };
}

/**
 * An upright pouch standing out of a face that looks along +x: its back at `x0`, `d` deep, its middle at (y, z), `w`
 * half wide, `h` half tall; its flap over the top a shade darker, a tab at its front.
 */
export function pouch(x0: number, d: number, y: number, z: number, w: number, h: number, mat: MaterialId, flap: MaterialId): PartDef[] {
  return [
    box(x0, x0 + d, { mat, w, h, y, z, round: Math.min(w, d) * 0.35, bevel: 0.006 }),
    box(x0 + d * 0.15, x0 + d + 0.004, { mat: flap, w: w + 0.003, h: h * 0.22, y, z: z + h * 0.82, round: Math.min(w, d) * 0.35, bevel: 0.004 }),
    box(x0 + d, x0 + d + 0.006, { mat: "buckle", w: w * 0.3, h: h * 0.16, y, z: z + h * 0.55, bevel: 0.002 }),
  ];
}

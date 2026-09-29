/**
 * Primitive part builders (P7b): the words a model is written in. Every
 * builder returns one plain-data PartDef (no undefined fields: the model
 * registry refuses what is not plain data).
 *
 * Parts that run along the model's x take their span (x0 → x1) and sit at
 * (y, z); `turn` turns a part about its own centre. Order matters where parts
 * meet: within a few millimetres of height a later part is laid over an
 * earlier one (as the soldiers' parts are), so write a detail after what it
 * sits on — a sight's emitter after its tube, a rail after its receiver. `h: 0` (the default for
 * boxes and tubes) makes a flat part — laid at its own height, round-looking
 * by its height-field normals, cheap; `solid: true` (or h > 0 for a box) one
 * the camera ray meets in 3D, which can be seen from any side.
 */
import type { AnimChannel, Detail, MaterialId, PartDef, PartShape, Point3, Turn } from "./model-types";

export interface PartOpts {
  readonly mat: MaterialId;
  readonly y?: number;
  readonly z?: number;
  readonly turn?: Partial<Turn>;
  readonly bevel?: number;
  readonly detail?: Detail;
  readonly n?: number;
  readonly anim?: AnimChannel;
  readonly travel?: number;
  readonly param?: number;
}

export const P = (x: number, y: number, z: number): Point3 => ({ x, y, z });

/** The fields of `o` that are set, with `turn` completed (a turn of zeros is no turn). */
function common(o: PartOpts): Partial<PartDef> {
  const out: Record<string, unknown> = {};
  if (o.bevel !== undefined) out.bevel = o.bevel;
  if (o.detail !== undefined && o.detail !== "none") out.detail = o.detail;
  if (o.n !== undefined) out.n = o.n;
  if (o.anim !== undefined && o.anim !== "none") out.anim = o.anim;
  if (o.travel !== undefined) out.travel = o.travel;
  if (o.param !== undefined) out.param = o.param;
  const t = o.turn;
  if (t && ((t.yaw ?? 0) !== 0 || (t.pitch ?? 0) !== 0 || (t.roll ?? 0) !== 0)) out.turn = { yaw: t.yaw ?? 0, pitch: t.pitch ?? 0, roll: t.roll ?? 0 };
  return out as Partial<PartDef>;
}

function part(shape: PartShape, at: Point3, len: number, w0: number, w1: number, h0: number, h1: number, o: PartOpts, extra: Partial<PartDef> = {}): PartDef {
  return { shape, at, len, w0, w1, h0, h1, mat: o.mat, ...common(o), ...extra };
}

export interface BoxOpts extends PartOpts {
  /** Half width at x0, and at x1 (a taper; default w). */
  readonly w: number;
  readonly w1?: number;
  /** Half height at x0 and x1 (0: flat). */
  readonly h?: number;
  readonly h1?: number;
  /** Corner radius (flat boxes: the outline's corners). */
  readonly round?: number;
  /** A flat box's taper as t² (a blade's point). */
  readonly curve?: boolean;
}

/** A box from x0 to x1 along x (tapered w → w1, h → h1). */
export function box(x0: number, x1: number, o: BoxOpts): PartDef {
  const extra: Partial<PartDef> = {};
  const r = o.round ?? 0;
  if (r > 0) (extra as { round: number }).round = r;
  if (o.curve) (extra as { curve: boolean }).curve = true;
  const h = o.h ?? 0;
  return part("box", P((x0 + x1) / 2, o.y ?? 0, o.z ?? 0), (x1 - x0) / 2, o.w, o.w1 ?? o.w, h, o.h1 ?? h, o, extra);
}

export interface TubeOpts extends PartOpts {
  /** Radius at x0, and at x1 (a cone; default r). */
  readonly r: number;
  readonly r1?: number;
  /** Met by the ray in 3D (default: flat, round by its normals). */
  readonly solid?: boolean;
  /** Rounded caps (a capsule) instead of flat ones. */
  readonly caps?: "flat" | "round";
}

/** A cylinder (or a cone) from x0 to x1 along x. */
export function tube(x0: number, x1: number, o: TubeOpts): PartDef {
  const r1 = o.r1 ?? o.r;
  const h0 = o.solid ? o.r : 0;
  const h1 = o.solid ? r1 : 0;
  const extra: Partial<PartDef> = o.caps === "round" ? { round: 1 } : {};
  return part("tube", P((x0 + x1) / 2, o.y ?? 0, o.z ?? 0), (x1 - x0) / 2, o.r, r1, h0, h1, o, extra);
}

export interface BallOpts extends Omit<PartOpts, "y" | "z"> {
  /** Radii along x, y and z (default r). */
  readonly r: number;
  readonly ry?: number;
  readonly rz?: number;
  readonly solid?: boolean;
}

/** An ellipsoid at `at`. */
export function ball(at: Point3, o: BallOpts): PartDef {
  const ry = o.ry ?? o.r;
  const rz = o.rz ?? o.r;
  return part("ball", at, o.r, ry, ry, o.solid === false ? 0 : rz, o.solid === false ? 0 : rz, o);
}

export interface DiscOpts extends Omit<PartOpts, "y" | "z"> {
  readonly r: number;
  /** Half height (0: a flat disc, a lens or a dial laid at `at`). */
  readonly h?: number;
}

/** A cylinder standing on its end at `at` (a knob, a lens, a drum, a turret ring): radius r, half height h. */
export function disc(at: Point3, o: DiscOpts): PartDef {
  return part("disc", at, o.r, o.r, o.r, o.h ?? 0, o.h ?? 0, o);
}

export interface RingOpts extends Omit<PartOpts, "y" | "z"> {
  /** Radius to the tube's centre, and the tube's radius. */
  readonly r: number;
  readonly tube: number;
}

/** A torus lying in its xy plane at `at` (a pull ring, a sling loop). */
export function ring(at: Point3, o: RingOpts): PartDef {
  return part("ring", at, o.r, o.tube, o.tube, 0, 0, o);
}

export interface ClusterOpts extends PartOpts {
  /** How many tubes, each tube's radius, and their distance from the axis. */
  readonly count: number;
  readonly r: number;
  readonly radius: number;
  readonly solid?: boolean;
}

/** `count` tubes round an axis from x0 to x1 (rotary barrels; anim "spin" turns them). */
export function cluster(x0: number, x1: number, o: ClusterOpts): PartDef {
  const h = o.solid ? o.r : 0;
  return part("cluster", P((x0 + x1) / 2, o.y ?? 0, o.z ?? 0), (x1 - x0) / 2, o.r, o.r, h, h, { ...o, n: o.count, param: o.radius });
}

/**
 * A bespoke GLSL part (render/glsl/model-custom.ts): `id` picks the function;
 * `min`/`max` its extent in the model frame (what the loop culls by). It is
 * drawn with the model's origin, yaw and pitch, as the part sees fit.
 */
export function custom(id: number, min: Point3, max: Point3, mat: MaterialId = "black"): PartDef {
  const at = P((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  return { shape: "custom", at, len: (max.x - min.x) / 2, w0: (max.y - min.y) / 2, w1: (max.y - min.y) / 2, h0: (max.z - min.z) / 2, h1: (max.z - min.z) / 2, mat, custom: id };
}

/**
 * Words the heavy guns' models share (heavy-models.ts, heavy-models-m134.ts)
 * beyond the part kit (model-kit.ts) and the rifles' words (rifles-kit.ts):
 * a barrel that glows with heat, a feed cover that rises in a belt reload
 * (anim "lid"), the belt's rounds running into the feed tray, a belt box, a
 * bipod folded under the barrel and a carrying handle.
 */
import { box, tube } from "../model-parts";
import type { MaterialId, PartDef } from "../model-types";
import { strut } from "./rifles-kit";

export { heldMag, ON_SIDE, pistolGrip, strut, trigger, W } from "./rifles-kit";

/** How far a feed cover swings up in a reload (rad about its front hinge). */
export const LID_OPEN = 1.15;

/** A barrel from x0 to x1 (radius r → r1) at height z that glows with heat after a long burst (anim "heat"). */
export function hotBarrel(x0: number, x1: number, o: { r: number; r1?: number; z: number; mat?: MaterialId }): PartDef {
  return tube(x0, x1, { mat: o.mat ?? "gunmetal", r: o.r, r1: o.r1, z: o.z, solid: true, bevel: 0.002, anim: "heat" });
}

/**
 * A feed cover from x0 to x1 over the receiver, hinged at its front: a slab `w` half wide and `h` half thick at
 * height z, and on top a rail `railW` half wide from `rail0` — written reaching down to the slab's foot, so both
 * share its hinge (anim "lid": a part turns about its own +x end's foot) and rise as one.
 */
export function feedCover(x0: number, x1: number, o: { w: number; h: number; z: number; rail0: number; railW?: number; mat?: MaterialId }): PartDef[] {
  const mat = o.mat ?? "black";
  const foot = o.z - o.h;
  const railTop = o.z + o.h + 0.0045;
  const lid = { anim: "lid" as const, travel: LID_OPEN };
  return [
    box(x0, x1, { mat, w: o.w, h: o.h, z: o.z, bevel: 0.0035, ...lid }),
    box(o.rail0, x1, { mat, w: o.railW ?? 0.0105, h: (railTop - foot) / 2, z: (railTop + foot) / 2, bevel: 0.0015, detail: "serrate", n: Math.round((x1 - o.rail0) / 0.01), ...lid }),
  ];
}

/**
 * The belt: its rounds' brass running up from the box on the left into the feed tray under the cover — a
 * ribbon of cases (serrated: one groove a round) laid on the receiver's left edge at `z`, `y` its middle.
 * Hidden while the box is off (anim "mag").
 */
export function beltIn(x0: number, x1: number, o: { y: number; z: number; w?: number }): PartDef {
  return box(x0, x1, { mat: "brass", w: o.w ?? 0.0105, h: 0.0055, y: o.y, z: o.z, bevel: 0.003, detail: "ribs", n: Math.round((x1 - x0) / 0.0095), anim: "mag" });
}

/** A belt box (or a soft pouch) under the receiver's left side: its body, and a band round it (a strap, a lid's seam). */
export function beltBox(x0: number, x1: number, o: { y: number; z: number; w: number; h: number; mat: MaterialId; band: MaterialId; round?: number }): PartDef[] {
  const bevel = o.round ?? 0.008;
  return [
    box(x0, x1, { mat: o.mat, w: o.w, h: o.h, y: o.y, z: o.z, bevel, anim: "mag" }),
    box(x0 + 0.004, x1 - 0.004, { mat: o.band, w: o.w + 0.0012, h: 0.006, y: o.y, z: o.z + o.h * 0.55, bevel: 0.002, anim: "mag" }),
  ];
}

/**
 * A bipod folded forward under the barrel: its yoke at x0 and a leg down each side of the barrel to x1, the feet
 * turned in; `z` the legs' height, `half` how far apart they lie.
 */
export function bipodFolded(x0: number, x1: number, o: { z: number; half: number; r?: number }): PartDef[] {
  const r = o.r ?? 0.0042;
  return [
    box(x0 - 0.014, x0 + 0.014, { mat: "black", w: o.half + 0.006, h: 0.009, z: o.z + 0.004, bevel: 0.003 }),
    strut([x0, o.half, o.z], [x1, o.half * 0.8, o.z + 0.004], r, "black"),
    strut([x0, -o.half, o.z], [x1, -o.half * 0.8, o.z + 0.004], r, "black"),
    box(x1 - 0.008, x1 + 0.004, { mat: "rubber", w: o.half * 0.8 + r * 1.6, h: r * 1.3, z: o.z + 0.004, bevel: 0.002 }),
  ];
}

/** A carrying handle over the barrel: two posts up from `base` and a grip bar along the top at `top`. */
export function carryHandle(x0: number, x1: number, o: { base: number; top: number; mat?: MaterialId; w?: number }): PartDef[] {
  const mat = o.mat ?? "black";
  const w = o.w ?? 0.0065;
  return [
    strut([x0, 0, o.base], [x0 + 0.018, 0, o.top], w, mat),
    strut([x1, 0, o.base], [x1 - 0.018, 0, o.top], w, mat),
    tube(x0 + 0.012, x1 - 0.012, { mat: "polymer", r: w * 1.35, z: o.top, solid: true, bevel: 0.002, detail: "ribs", n: 6 }),
  ];
}

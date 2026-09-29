/**
 * The SMGs' own words for models (P7b), on top of the gunsmith's kit
 * (model-kit.ts) and the primitives (model-parts.ts): what these guns share
 * and the rifles do not — a magazine through a raked pistol grip (the
 * machine pistols'), a strut stock, a stamped trigger guard, a strap, a
 * serrated grip panel, sights. Same frame as every weapon: x along the
 * barrel from the firing hand's grip, y right, z up, metres.
 */
import { box, P, ring, tube } from "../model-parts";
import type { MaterialId, PartDef } from "../model-types";

/** A point `d` down a grip whose top is at (x, top), raked back by `rake` (rad): where its axis runs. */
export const downGrip = (x: number, top: number, rake: number, d: number): { x: number; z: number } => ({
  x: x - Math.sin(rake) * d,
  z: top - Math.cos(rake) * d,
});

/**
 * A box magazine inside a raked pistol grip (MAC-10, MP9, MP7): from `from`
 * down the grip's axis to `to`, the grip's rake, a base plate on its foot.
 * Hidden while it is out of the gun (anim "mag").
 */
export function gripMag(x: number, o: { top: number; rake: number; from: number; to: number; depth: number; w: number; mat: MaterialId; base?: MaterialId }): PartDef[] {
  const mid = downGrip(x, o.top, o.rake, (o.from + o.to) / 2);
  const foot = downGrip(x, o.top, o.rake, o.to - 0.004);
  const len = (o.to - o.from) / 2;
  const turn = { pitch: -o.rake };
  return [
    box(mid.x - o.depth / 2, mid.x + o.depth / 2, { mat: o.mat, w: o.w, h: len, z: mid.z, bevel: 0.003, anim: "mag", turn }),
    box(foot.x - o.depth / 2 - 0.003, foot.x + o.depth / 2 + 0.003, { mat: o.base ?? o.mat, w: o.w * 1.12, h: 0.005, z: foot.z, bevel: 0.002, anim: "mag", turn }),
  ];
}

/** A strut from (x0, z0) to (x1, z1) in the gun's side plane, at `y`: a rod of radius r (a stock's). */
export function strut(x0: number, z0: number, x1: number, z1: number, o: { r: number; y?: number; mat: MaterialId }): PartDef {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return tube(cx - len / 2, cx + len / 2, { mat: o.mat, r: o.r, z: cz, y: o.y, solid: true, bevel: 0.0015, turn: { pitch: Math.atan2(z1 - z0, x1 - x0) } });
}

/** A flat bar from (x0, z0) to (x1, z1) in the side plane: `w` half wide, `h` half thick (a skeletal stock's frame, a trigger guard's). */
export function bar(x0: number, z0: number, x1: number, z1: number, o: { w: number; h: number; y?: number; mat: MaterialId; bevel?: number }): PartDef {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return box(cx - len / 2, cx + len / 2, { mat: o.mat, w: o.w, h: o.h, z: cz, y: o.y, bevel: o.bevel ?? 0.002, turn: { pitch: Math.atan2(z1 - z0, x1 - x0) } });
}

/** A trigger guard: the bar under the trigger from x0 to x1 at `bottom`, its front post up to `top`, and the trigger. */
export function triggerGuard(x0: number, x1: number, o: { bottom: number; top: number; w?: number; mat?: MaterialId }): PartDef[] {
  const w = o.w ?? 0.0045;
  const mat = o.mat ?? "black";
  return [
    box(x0, x1, { mat, w, h: 0.0022, z: o.bottom, bevel: 0.0012 }),
    box(x1 - 0.005, x1, { mat, w, h: (o.top - o.bottom) / 2, z: (o.top + o.bottom) / 2, bevel: 0.0012 }),
    box(x0 + 0.012, x0 + 0.019, { mat: "black", w: 0.0025, h: (o.top - o.bottom) * 0.36, z: o.top - (o.top - o.bottom) * 0.4, bevel: 0.001, turn: { pitch: -0.35 } }),
  ];
}

/** A sling or strap hanging in a loop under the gun at (x, z): its ring `r` wide (seen from the side; edge on from above). */
export const strap = (x: number, z: number, r: number, mat: MaterialId = "leather"): PartDef => ({
  ...ring(P(x, 0, z), { mat, r, tube: 0.0032 }),
  turn: { yaw: 0, pitch: 0, roll: Math.PI / 2 },
});

/** A plate on the right side of a receiver (an ejection port's dark window), flush with the side at half width `side`. */
export const port = (x0: number, x1: number, o: { side: number; z: number; h: number; mat?: MaterialId }): PartDef =>
  box(x0, x1, { mat: o.mat ?? "black", w: 0.0012, h: o.h, y: o.side, z: o.z, bevel: 0.0008 });

/** A sight's post or plate on top at x: `w` half wide, rising `h` over `base`. */
export const post = (x: number, o: { base: number; h: number; w: number; len?: number; mat?: MaterialId }): PartDef =>
  box(x - (o.len ?? 0.005), x + (o.len ?? 0.005), { mat: o.mat ?? "black", w: o.w, h: o.h / 2, z: o.base + o.h / 2, bevel: 0.0012 });

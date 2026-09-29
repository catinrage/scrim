/**
 * A gunsmith's words for models (P7b), built on the primitives
 * (model-parts.ts): barrels, muzzle devices, suppressors, optics, rails,
 * stocks, grips, magazines, drums, belts, rotary barrels, lights, slides.
 * Each returns the plain parts it is made of, in the weapon frame (x along
 * the barrel from the firing hand's grip, y right, z up, metres; `z` is the
 * part's axis or centre height — a rifle's bore sits 0.05 over the grip).
 * Everything is solid, so a gun reads from any side: in the hands from
 * above, lying on its side on the floor.
 */
import { ball, box, cluster, disc, P, tube } from "./model-parts";
import type { MaterialId, PartDef } from "./model-types";

/** A barrel from x0 to x1 (radius r, or r → r1), at height z. */
export function barrel(x0: number, x1: number, o: { r: number; r1?: number; z: number; mat?: MaterialId; y?: number }): PartDef[] {
  return [tube(x0, x1, { mat: o.mat ?? "gunmetal", r: o.r, r1: o.r1, z: o.z, y: o.y, solid: true, bevel: 0.002 })];
}

/** A muzzle device on a barrel's end: a slotted flash hider, a ported brake, or a plain crown with its bore. */
export function muzzle(kind: "hider" | "brake" | "crown", x0: number, x1: number, o: { r: number; z: number; mat?: MaterialId }): PartDef[] {
  const mat = o.mat ?? (kind === "crown" ? "gunmetal" : "black");
  if (kind === "crown") return [tube(x0, x1, { mat, r: o.r, z: o.z, solid: true, bevel: 0.002, detail: "bore", param: o.r * 0.55 })];
  return [
    tube(x0, x1, { mat, r: o.r, z: o.z, solid: true, bevel: 0.002, detail: "slots", n: kind === "hider" ? 5 : 3 }),
    tube(x1 - 0.002, x1, { mat, r: o.r * 0.97, z: o.z, solid: true, detail: "bore", param: o.r * 0.5 }),
  ];
}

/** A suppressor: a ribbed can with a flat front cap. */
export function suppressor(x0: number, x1: number, o: { r: number; z: number; mat?: MaterialId }): PartDef[] {
  const mat = o.mat ?? "black";
  return [
    tube(x0, x1 - 0.004, { mat, r: o.r, z: o.z, solid: true, bevel: 0.003, detail: "ribs", n: Math.round((x1 - x0) / 0.012) }),
    tube(x1 - 0.004, x1, { mat, r: o.r * 0.96, z: o.z, solid: true, bevel: 0.002, detail: "bore", param: o.r * 0.35 }),
  ];
}

/** A rail (Picatinny) from x0 to x1: a serrated strip, its top at `top`. */
export function rail(x0: number, x1: number, o: { top: number; w?: number; y?: number; mat?: MaterialId }): PartDef[] {
  const h = 0.0035;
  return [box(x0, x1, { mat: o.mat ?? "black", w: o.w ?? 0.011, h, z: o.top - h, y: o.y, bevel: 0.0015, detail: "serrate", n: Math.round((x1 - x0) / 0.01) })];
}

/**
 * A scope: its eyepiece bell (x0 end), its tube, turrets over the middle, its objective bell (x1 end) and the
 * lens glinting in it. `z`: its axis; `r`: the tube's radius; `eye`, `obj`: the bells' radii.
 */
export function scope(x0: number, x1: number, o: { z: number; r: number; eye: number; obj: number; mat?: MaterialId }): PartDef[] {
  const mat = o.mat ?? "black";
  const len = x1 - x0;
  const e1 = x0 + len * 0.22;
  const o0 = x1 - len * 0.3;
  const mid = (e1 + o0) / 2;
  return [
    tube(x0, e1, { mat, r: o.eye, r1: o.r * 1.1, z: o.z, solid: true, bevel: 0.003 }),
    tube(e1, o0, { mat, r: o.r, z: o.z, solid: true, bevel: 0.002 }),
    tube(o0, x1, { mat, r: o.r * 1.1, r1: o.obj, z: o.z, solid: true, bevel: 0.003 }),
    disc(P(mid, 0, o.z + o.r + 0.004), { mat, r: o.r * 0.62, h: 0.0045, bevel: 0.0015, detail: "knurl", n: 8 }),
    { ...disc(P(mid, o.r + 0.004, o.z), { mat, r: o.r * 0.55, h: 0.004, bevel: 0.0015 }), turn: { yaw: 0, pitch: 0, roll: -Math.PI / 2 } },
    // The objective lens, tipped up out of the bell's mouth so it catches the light from above.
    { ...disc(P(x1 - 0.004, 0, o.z + o.obj * 0.12), { mat: "glass", r: o.obj * 0.86, h: 0.0012 }), turn: { yaw: 0, pitch: -1.05, roll: 0 } },
    { ...disc(P(x0 + 0.003, 0, o.z + o.eye * 0.1), { mat: "glass", r: o.eye * 0.8, h: 0.001 }), turn: { yaw: 0, pitch: 1.1, roll: 0 } },
  ];
}

/** A red-dot sight on its mount: a short tube, coated lenses at both ends, the red emitter glinting at the back. */
export function redDot(x0: number, x1: number, o: { z: number; r: number; base: number; mat?: MaterialId }): PartDef[] {
  const mat = o.mat ?? "black";
  return [
    box(x0 + 0.008, x1 - 0.008, { mat, w: o.r * 0.7, h: (o.z - o.base) / 2, z: (o.z + o.base) / 2, bevel: 0.002 }),
    tube(x0, x1, { mat, r: o.r, z: o.z, solid: true, bevel: 0.003 }),
    { ...disc(P(x1 - 0.002, 0, o.z + o.r * 0.15), { mat: "glass", r: o.r * 0.8, h: 0.001 }), turn: { yaw: 0, pitch: -1.1, roll: 0 } },
    { ...disc(P(x0 + 0.002, 0, o.z + o.r * 0.15), { mat: "glass", r: o.r * 0.8, h: 0.001 }), turn: { yaw: 0, pitch: 1.1, roll: 0 } },
    { ...disc(P(x0 + 0.003, 0, o.z + o.r * 0.35), { mat: "lens-red", r: o.r * 0.28, h: 0.0008 }), turn: { yaw: 0, pitch: 1.1, roll: 0 } },
    // The emitter's window on top, the red that tells a red dot from above.
    disc(P(x0 + (x1 - x0) * 0.3, 0, o.z + o.r + 0.0006), { mat: "lens-red", r: o.r * 0.32, h: 0.0006 }),
  ];
}

/**
 * A stock from x0 (the butt) to x1 (where it meets the receiver): tall at the butt (h0) to the wrist (h1), its
 * centre `drop` lower at the butt than at the wrist, a rubber pad on its end.
 */
export function stock(x0: number, x1: number, o: { z: number; w0: number; w1: number; h0: number; h1: number; drop?: number; mat: MaterialId; bevel?: number }): PartDef[] {
  const pitch = Math.atan2(o.drop ?? 0, x1 - x0);
  const zc = o.z - (o.drop ?? 0) / 2;
  const zButt = o.z - (o.drop ?? 0);
  return [
    box(x0, x1, { mat: o.mat, w: o.w0, w1: o.w1, h: o.h0, h1: o.h1, z: zc, bevel: o.bevel ?? 0.008, turn: { pitch } }),
    box(x0 - 0.008, x0 + 0.002, { mat: "rubber", w: o.w0 * 1.02, h: o.h0 * 1.02, z: zButt, bevel: 0.003, turn: { pitch } }),
  ];
}

/** A pistol grip under the grip point: `rake` (rad) back from upright, `len` long, `w` half wide. */
export function grip(x: number, o: { top: number; len: number; w: number; rake: number; depth?: number; mat: MaterialId; detail?: boolean }): PartDef[] {
  const half = o.len / 2;
  const cx = x - Math.sin(o.rake) * half;
  const cz = o.top - Math.cos(o.rake) * half;
  const part = box(cx - (o.depth ?? 0.016), cx + (o.depth ?? 0.016), { mat: o.mat, w: o.w, h: half, z: cz, bevel: 0.006, turn: { pitch: -o.rake } });
  return [o.detail ? { ...part, detail: "knurl", n: 10 } : part];
}

/**
 * A box magazine under the well at x: `len` long below `top`, `depth` front to back, `w` half wide, curved forward
 * by `curve` (rad, a rifle's) in two pieces. Hidden while it is out of the gun (anim "mag").
 */
export function magazine(x: number, o: { top: number; len: number; depth: number; w: number; curve?: number; mat: MaterialId }): PartDef[] {
  const curve = o.curve ?? 0;
  const h1 = o.len * 0.45;
  const h2 = o.len * 0.55;
  const upper = box(x - o.depth / 2, x + o.depth / 2, { mat: o.mat, w: o.w, h: h1 / 2, z: o.top - h1 / 2, bevel: 0.003, anim: "mag" });
  if (curve === 0) return [{ ...upper, h0: o.len / 2, h1: o.len / 2, at: P(x, 0, o.top - o.len / 2) }];
  // The lower piece starts inside the upper one, so the bend shows no gap on its outer side.
  const overlap = o.depth * Math.sin(curve) * 0.6;
  const cx = x + Math.sin(curve) * (h2 - overlap) * 0.5;
  const cz = o.top - h1 + overlap - Math.cos(curve) * (h2 + overlap) * 0.5;
  return [upper, box(cx - o.depth / 2, cx + o.depth / 2, { mat: o.mat, w: o.w * 0.98, h: (h2 + overlap) / 2, z: cz, bevel: 0.003, anim: "mag", turn: { pitch: curve } })];
}

/** A drum magazine under (or beside) the gun at (x, y, z): a ribbed can on its end, `r` wide, `h` half thick. */
export function drum(x: number, o: { y?: number; z: number; r: number; h: number; mat: MaterialId }): PartDef[] {
  return [
    { ...disc(P(x, o.y ?? 0, o.z), { mat: o.mat, r: o.r, h: o.h, bevel: 0.006, anim: "mag" }), detail: "ribs", n: 6 },
    disc(P(x, o.y ?? 0, o.z + o.h + 0.001), { mat: "gunmetal", r: o.r * 0.35, h: 0.002, bevel: 0.001, anim: "mag" }),
  ];
}

/** An ammunition belt: a box on the gun's left, the links' brass running into the feed on top. */
export function belt(x0: number, x1: number, o: { z: number; y: number; w: number; h: number; mat?: MaterialId }): PartDef[] {
  return [
    box(x0, x1, { mat: o.mat ?? "olive", w: o.w, h: o.h, z: o.z, y: o.y, bevel: 0.006, anim: "mag" }),
    box(x0 + 0.01, x1 - 0.01, { mat: "brass", w: 0.012, h: 0.005, z: o.z + o.h + 0.004, y: o.y + o.w * 0.6, detail: "serrate", n: Math.round((x1 - x0) / 0.008), anim: "mag", turn: { yaw: 0.25 } }),
  ];
}

/** Rotary barrels (a minigun): `n` barrels round the axis at z, clamped front and back; anim "spin" turns them. */
export function rotary(x0: number, x1: number, o: { z: number; n: number; r: number; radius: number }): PartDef[] {
  return [
    cluster(x0, x1, { mat: "gunmetal", count: o.n, r: o.r, radius: o.radius, z: o.z, solid: true, anim: "spin" }),
    tube(x0, x0 + 0.03, { mat: "black", r: o.radius + o.r * 1.6, z: o.z, solid: true, bevel: 0.003 }),
    tube(x1 - 0.12, x1 - 0.1, { mat: "black", r: o.radius + o.r * 1.4, z: o.z, solid: true, bevel: 0.002 }),
  ];
}

/** A weapon light: its body and the lens that glows while it is on (anim "light"), lens forward. */
export function light(x0: number, x1: number, o: { y: number; z: number; r: number; mat?: MaterialId }): PartDef[] {
  return [
    tube(x0, x1 - 0.004, { mat: o.mat ?? "black", r: o.r, z: o.z, y: o.y, solid: true, bevel: 0.002, detail: "ribs", n: 3 }),
    tube(x1 - 0.004, x1, { mat: "light", r: o.r * 0.92, z: o.z, y: o.y, solid: true, anim: "light" }),
  ];
}

/** A pistol's slide from x0 to x1: its rear cocking serrations; it runs back by `travel` (anim "action"). */
export function slide(x0: number, x1: number, o: { w: number; h: number; z: number; travel: number; mat?: MaterialId }): PartDef[] {
  const mat = o.mat ?? "black";
  const rear = x0 + (x1 - x0) * 0.2;
  const common = { mat, w: o.w, h: o.h, z: o.z, bevel: 0.0025, anim: "action" as const, travel: o.travel };
  return [box(x0, rear, { ...common, detail: "serrate", n: 7 }), box(rear, x1, common)];
}

/** A small round knob or sight bead at a point. */
export const bead = (x: number, y: number, z: number, r: number, mat: MaterialId): PartDef => ball(P(x, y, z), { mat, r });

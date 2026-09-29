/**
 * Words the rifles' models share (rifles-models.ts, rifles-models-2.ts) beyond
 * the part kit (model-kit.ts): a three-piece curved magazine, a strut between
 * two points (skeletal stocks, folded bipod legs, a bent charging handle), the
 * rest pose and the magazine in the off hand.
 */
import type { WPoint } from "../../rig/holds";
import { box, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef, RestPose } from "../model-types";

export const W = (x: number, y: number, z: number): WPoint => ({ x, y, z });
export const ON_SIDE: RestPose = { roll: Math.PI / 2 };
/** The magazine the off hand holds in a reload: its half length and colour (linear, as the atlas stores it). */
const f32 = Math.fround;
export const heldMag = (len: number, c: readonly [number, number, number]): ModelDef["held"] => ({ len, color: [f32(c[0]), f32(c[1]), f32(c[2])] });

/**
 * A curved box magazine in `n` slices (five by default: a smooth arc where the
 * kit's two pieces kink): under the well at x, `len` long below `top`, `depth`
 * front to back (growing by `flare` to the foot), `w` half wide, its foot
 * `curve` rad forward of upright. Each slice starts inside the one above it,
 * so the bend shows no gap on its outer side. Hidden while it is out (anim "mag").
 */
export function banana(x: number, o: { top: number; len: number; depth: number; w: number; curve: number; mat: MaterialId; n?: number; flare?: number }): PartDef[] {
  const n = o.n ?? 5;
  const piece = o.len / n;
  const out: PartDef[] = [];
  let jx = x;
  let jz = o.top;
  for (let k = 0; k < n; k++) {
    const pitch = (o.curve * k) / (n - 1);
    const depth = o.depth * (1 + ((o.flare ?? 0) * k) / (n - 1));
    const grow = k === 0 ? 0 : depth * Math.sin(o.curve / (n - 1)) * 0.6 + 0.004;
    const half = (piece + grow) / 2;
    const sx = Math.sin(pitch);
    const cz = Math.cos(pitch);
    // The slice's centre, `half − grow` below the joint along its own axis (tipped forward by its pitch).
    const cx = jx + sx * (half - grow);
    const czz = jz - cz * (half - grow);
    out.push(box(cx - depth / 2, cx + depth / 2, { mat: o.mat, w: o.w, h: half, z: czz, bevel: 0.0025, anim: "mag", turn: { pitch } }));
    jx += sx * piece;
    jz -= cz * piece;
  }
  return out;
}

/** A thin tube from point a to point b (a skeletal stock's bar, a folded leg). */
export function strut(a: readonly [number, number, number], b: readonly [number, number, number], r: number, mat: MaterialId): PartDef {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const flat = Math.hypot(dx, dy);
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as const;
  return tube(c[0] - len / 2, c[0] + len / 2, { mat, r, y: c[1], z: c[2], solid: true, bevel: 0.0015, turn: { yaw: Math.atan2(dy, dx), pitch: Math.atan2(dz, flat) } });
}


/**
 * A moulded pistol grip under the grip point (the kit's `grip` is a plank): raked `rake` rad back from upright,
 * `len` long, `depth` front to back; its back edge runs longer than its front (the tang under the web of the hand),
 * it is a little wider at the back, and rounded well. `stipple`: the knurled texture of a rubber grip.
 */
export function pistolGrip(x: number, o: { top: number; len: number; rake: number; w: number; depth: number; mat: MaterialId; stipple?: boolean }): PartDef[] {
  const half = o.len / 2;
  const cx = x - Math.sin(o.rake) * half;
  const cz = o.top - Math.cos(o.rake) * half;
  const grip = box(cx - o.depth, cx + o.depth, { mat: o.mat, w: o.w * 1.06, w1: o.w * 0.9, h: half * 1.04, h1: half * 0.9, z: cz, bevel: Math.min(0.009, o.depth * 0.5), turn: { pitch: -o.rake } });
  return [o.stipple ? { ...grip, detail: "knurl", n: 10 } : grip];
}

/** A trigger's blade in its guard, just ahead of the grip (curved back by its pitch). */
export const trigger = (x: number, z: number, mat: MaterialId = "black"): PartDef =>
  box(x - 0.0035, x + 0.0035, { mat, w: 0.0022, h: 0.0085, z, bevel: 0.0012, turn: { pitch: 0.28 } });

/** A scope ring under a scope's tube at x: a thin clamp from the rail up round the tube. */
export const scopeRing = (x: number, o: { base: number; top: number; w: number; mat?: MaterialId }): PartDef =>
  box(x - 0.0065, x + 0.0065, { mat: o.mat ?? "black", w: o.w, h: (o.top - o.base) / 2, z: (o.top + o.base) / 2, bevel: 0.0025 });

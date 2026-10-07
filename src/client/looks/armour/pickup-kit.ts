/**
 * The words the armours' pickups (pickups.ts) are made of — each piece as it lies on the floor, in its frame: x along
 * its length, y across, z up from the floor (m):
 *
 *  - `pickup`: a piece's model as an item lying (never held: worn from its slot; an item's 32 parts at most);
 *  - `panel`: a padded panel lying flat, bound round its edge in a darker tape;
 *  - `molle`: rows of webbing sewn across a panel's face;
 *  - `topPouch`: a pouch sewn on a face, its flap over its end and the flap's tab;
 *  - `buckle`: a side-release buckle;
 *  - `cord`: a cord or a strap through points, lying where it falls;
 *  - `moved`: parts turned and set down elsewhere (a worn helmet's, set by the piece it came off).
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, P } from "../model-parts";
import type { Detail, MaterialId, ModelDef, PartDef, Point3 } from "../model-types";
import { strap } from "./kit";

/** A thing never held (worn in its slot): its anchors only say where its middle is. */
function lying(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, 0, top), travel: 0, kick: 0 };
}

/** Piece `id` lying: `parts`, about `length` m either way of its middle. */
export const pickup = (id: string, parts: PartDef[], length = 0.25): ModelDef => ({ id, anchors: lying(-length, length, 0.08), rest: { roll: 0 }, parts });

export interface PanelOpts {
  /** Its edge's binding (none: unbound). */
  readonly bind?: MaterialId;
  /** Half wide at x1 (a taper: a plate's shoulders), and across at `y`. */
  readonly w1?: number;
  readonly y?: number;
  /** Turned on the floor and tipped along its length (rad), its corners' radius. */
  readonly yaw?: number;
  readonly pitch?: number;
  readonly round?: number;
  /** A pattern over it (quilting's channels: ribs), `n` repeats. */
  readonly detail?: Detail;
  readonly n?: number;
}

/** A padded panel from `x0` to `x1`, `w` half wide, its top `top` up and `t` thick, in `mat`: bound in `bind` round its edge. */
export function panel(x0: number, x1: number, w: number, top: number, t: number, mat: MaterialId, o: PanelOpts = {}): PartDef[] {
  const round = o.round ?? Math.min(0.06, w * 0.45);
  const turn = o.yaw || o.pitch ? { yaw: o.yaw ?? 0, pitch: o.pitch ?? 0 } : undefined;
  const parts: PartDef[] = [];
  if (o.bind) parts.push(box(x0 - 0.005, x1 + 0.005, { mat: o.bind, w: w + 0.005, w1: (o.w1 ?? w) + 0.005, h: t / 2, y: o.y, z: top - t / 2 - 0.0025, round: round + 0.005, bevel: 0.004, turn }));
  parts.push(box(x0, x1, { mat, w, w1: o.w1 ?? w, h: t / 2, y: o.y, z: top - t / 2, round, bevel: Math.min(0.012, t * 0.45), turn, detail: o.detail, n: o.n }));
  return parts;
}

/** Parts moved: turned `yaw` on the floor about their frame's origin, then put (dx, dy, dz) off it (a helmet set down by a vest). */
export function moved(parts: readonly PartDef[], dx: number, dy: number, dz: number, yaw = 0): PartDef[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return parts.map((p) => ({
    ...p,
    at: P(dx + p.at.x * c - p.at.y * s, dy + p.at.x * s + p.at.y * c, dz + p.at.z),
    ...(yaw !== 0 || p.turn ? { turn: { yaw: (p.turn?.yaw ?? 0) + yaw, pitch: p.turn?.pitch ?? 0, roll: p.turn?.roll ?? 0 } } : {}),
  }));
}

/** `n` rows of webbing sewn across a face at height `top`, from `x0` to `x1`, `w` half wide. */
export function molle(x0: number, x1: number, w: number, top: number, n: number, mat: MaterialId, y = 0): PartDef[] {
  const out: PartDef[] = [];
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    out.push(box(x - 0.007, x + 0.007, { mat, w, h: 0.002, y, z: top + 0.002, round: 0.003, bevel: 0.0015 }));
  }
  return out;
}

/** A pouch sewn on a face at height `top`: from `x0` to `x1`, `w` half wide, `h` tall, at `y`; its flap over the `x1` end, the flap's tab. */
export function topPouch(x0: number, x1: number, y: number, w: number, top: number, h: number, mat: MaterialId, tab: MaterialId = "buckle"): PartDef[] {
  const r = Math.min(w, h) * 0.45;
  return [
    box(x0, x1, { mat, w, h: h / 2, y, z: top + h / 2, round: r, bevel: 0.006 }),
    box(x1 - (x1 - x0) * 0.42, x1 + 0.005, { mat, w: w + 0.003, h: 0.005, y, z: top + h + 0.003, round: r, bevel: 0.004 }),
    box(x1 - 0.008, x1 + 0.012, { mat: tab, w: w * 0.32, h: 0.004, y, z: top + h + 0.007, round: 0.004, bevel: 0.002 }),
  ];
}

/** A side-release buckle at `at`, its length turned `yaw` on the floor. */
export const buckle = (at: Point3, yaw: number): PartDef => ({ ...box(-0.017, 0.017, { mat: "buckle", w: 0.014, w1: 0.011, h: 0.004, round: 0.005, bevel: 0.002, turn: { yaw } }), at });

/** A cord, a cable or a strap lying through `points`, `w` half wide (and as thick, a cord; `h`: a strap's). */
export const cord = (points: readonly Point3[], mat: MaterialId, w: number, h = w): PartDef[] => strap(points, { mat, w, h, round: Math.min(w, h) * 0.95 });

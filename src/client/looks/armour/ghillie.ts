/**
 * The ghillie suit: a shaggy cloak of jute over a drab field suit (suits.ts `suit-ghillie`) that breaks the body's
 * outline — from overhead a draped mound, mottled, its edge ragged. A hood falls round the head, a mantle over the
 * shoulders and down the back wider than the body, a skirt from the belt to the knees, the arms wrapped to the wrists
 * and the legs to the boots. Each is a netting of lumps (the depth between the strips) under flat ribbons of jute tied
 * on in rows and draped over it with gravity — each lying over the row below as shingles do, down the netting's
 * slope and back onto its curve, its end hanging free past it (longer down the back than over the chest, short over
 * the face) —, a leaf scrap here and there. Every ribbon is painted with the ground the wearer stands on (the pieces'
 * `ground` paint: client/armour-wear.ts — sand, dry earth, stone, gravel, snow), in five tones near it; they sway
 * (lagging the body, moving in the wind); burning, they char and glow (the dressed models' scorch and embers). The
 * side's colour is a short tag tied at the left shoulder.
 *
 * The ribbons are laid by a fixed hash of their number: the same shag every time, on every machine.
 */
import type { MaterialId, ModelDef, PartDef, Point3 } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seg, shell } from "./kit";
import type { ArmourLook } from "./types";

/** A number in [0, 1) for ribbon `i` of layer `k`: fixed, scattered. */
const hash = (i: number, k: number): number => {
  const h = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

/** The ribbons' tones, weighted: the deep and dark ones the most (a ghillie is darker than the ground it lies on). */
const TONES: readonly MaterialId[] = ["jute-deep", "jute-dark", "jute-dark", "jute-mid", "jute-mid", "jute-light", "jute-leaf", "jute-dark", "jute-mid", "jute-leaf"];
const toneOf = (i: number, k: number): MaterialId => TONES[Math.floor(hash(i, k + 7) * TONES.length)]!;

export type V = [number, number, number];
export const norm = (v: V): V => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * A flat ribbon from `a` to `b`, `w` → `w1` wide (halves), its face toward `n` (the model turn's roll that lays a
 * seg's plane on it: rig/armour-frames.ts turnAxes); its corners rounded off (a strip's ends) unless `edge` says
 * (a sheet's: square, soft-cornered, a thin edge).
 */
export function ribbon(a: Point3, b: Point3, n: V, w: number, w1: number, mat: MaterialId, edge?: { readonly round: number; readonly bevel: number }): PartDef {
  const t = norm([b.x - a.x, b.y - a.y, b.z - a.z]);
  const yaw = Math.atan2(t[1], t[0]);
  const pitch = Math.atan2(t[2], Math.hypot(t[0], t[1]));
  const r0: V = [-Math.sin(yaw), Math.cos(yaw), 0];
  const u0: V = [-Math.cos(yaw) * Math.sin(pitch), -Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch)];
  // The face's normal square to the ribbon; never down (seen from overhead, a ribbon shows its face).
  const d = dot(n, t);
  let m = norm([n[0] - t[0] * d, n[1] - t[1] * d, n[2] - t[2] * d]);
  if (dot(m, u0) < -0.2 && m[2] < 0) m = [-m[0], -m[1], -m[2]];
  return seg(a, b, { mat, w, w1, h: 0, round: edge?.round ?? Math.min(w, w1) * 0.9, bevel: edge?.bevel ?? 0.006, roll: Math.atan2(-dot(r0, m), dot(u0, m)) });
}

/** A long strip hanging from `a` toward `b` with a kink between (jute hangs crumpled), its face toward `n`. */
function fringe(a: Point3, b: Point3, n: V, i: number, k: number, wide = 1): PartDef[] {
  const mat = toneOf(i, k);
  const w = (0.016 + 0.01 * hash(i, k + 10)) * wide;
  const t = 0.45 + 0.2 * hash(i, k + 8);
  const side = (hash(i, k + 9) - 0.5) * 0.24;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const m = P(a.x + dx * t - dy * side, a.y + dy * t + dx * side, a.z + (b.z - a.z) * t - 0.015);
  return [ribbon(a, m, n, w, w * 0.9, mat), ribbon(m, b, n, w * 0.9, w * 0.6, mat)];
}

/** The ellipsoid (centre `c`, radii `r`): its point toward (azimuth, elevation), and its outward normal there. */
function onShell(c: Point3, r: Point3, az: number, el: number): { p: V; n: V } {
  const e: V = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  return { p: [c.x + r.x * e[0], c.y + r.y * e[1], c.z + r.z * e[2]], n: norm([e[0] / r.x, e[1] / r.y, e[2] / r.z]) };
}

/** Back onto the ellipsoid from its centre: the point of it in the direction of `q`, and its normal. */
function ontoShell(c: Point3, r: Point3, q: V): { p: V; n: V } {
  const u: V = [(q[0] - c.x) / r.x, (q[1] - c.y) / r.y, (q[2] - c.z) / r.z];
  const k = 1 / (Math.hypot(u[0], u[1], u[2]) || 1);
  return { p: [c.x + (q[0] - c.x) * k, c.y + (q[1] - c.y) * k, c.z + (q[2] - c.z) * k], n: norm([u[0] / r.x, u[1] / r.y, u[2] / r.z]) };
}

/** The way a strip lying where the normal is `n` falls: down the slope (at the crown, out along `az`), turned `spin` about `n`. */
function downhill(n: V, az: number, spin: number): V {
  let t: V = [n[0] * n[2], n[1] * n[2], n[2] * n[2] - 1];
  if (Math.hypot(t[0], t[1], t[2]) < 0.2) t = [Math.cos(az), Math.sin(az), -0.3];
  const d = dot(t, n);
  t = norm([t[0] - n[0] * d, t[1] - n[1] * d, t[2] - n[2] * d]);
  const b = cross(n, t);
  return norm([t[0] * Math.cos(spin) + b[0] * Math.sin(spin), t[1] * Math.cos(spin) + b[1] * Math.sin(spin), t[2] * Math.cos(spin) + b[2] * Math.sin(spin)]);
}

/** A row of strips tied round an ellipsoid of netting at elevation `el` (rad), `n` of them over azimuths `from`..`to`. */
interface Row {
  readonly el: number;
  readonly n: number;
  /** Their lengths (m, shortest to longest) and the share of each that hangs free past where it leaves the netting. */
  readonly len: readonly [number, number];
  readonly hang: number;
}

/**
 * Strips draped over an ellipsoid of netting (centre `c`, radii `r`), row by row from the lowest up (each row lies
 * over the one below, as shingles do), over azimuths `from`..`to` (rad; x forward): each tied at its spot, lying over
 * the netting as it falls — down its slope, turned a little each way, back onto its curve — and its end hanging free,
 * straight down and a little out. `k`: the layer (for the hash); `short`: how much shorter the strips toward the front
 * are (the face, the chest), 0..1.
 */
function draped(c: Point3, r: Point3, rows: readonly Row[], from: number, to: number, k: number, short = 0): PartDef[] {
  const parts: PartDef[] = [];
  const lift = 0.009;
  rows.forEach((row, ri) => {
    for (let j = 0; j < row.n; j++) {
      const i = ri * 31 + j;
      const az = from + ((j + 0.5 + (ri % 2) * 0.5 + (hash(i, k) - 0.5) * 0.6) / row.n) * (to - from);
      const el = row.el + (hash(i, k + 1) - 0.5) * 0.18;
      const len = (row.len[0] + (row.len[1] - row.len[0]) * hash(i, k + 2)) * (1 - short * Math.max(0, Math.cos(az)) ** 2);
      const w = 0.019 + 0.015 * hash(i, k + 3);
      const tone = toneOf(i, k);
      const s0 = onShell(c, r, az, el);
      const t = downhill(s0.n, az, (hash(i, k + 4) - 0.5) * 0.6);
      const lying = len * (1 - row.hang);
      const s1 = ontoShell(c, r, [s0.p[0] + t[0] * lying, s0.p[1] + t[1] * lying, s0.p[2] + t[2] * lying]);
      const p0 = P(s0.p[0] + s0.n[0] * lift, s0.p[1] + s0.n[1] * lift, s0.p[2] + s0.n[2] * lift);
      const p1 = P(s1.p[0] + s1.n[0] * lift * 1.4, s1.p[1] + s1.n[1] * lift * 1.4, s1.p[2] + s1.n[2] * lift * 1.4);
      parts.push(ribbon(p0, p1, norm([s0.n[0] + s1.n[0], s0.n[1] + s1.n[1], s0.n[2] + s1.n[2]]), w, w * 0.9, tone));
      // A leaf scrap caught at its knot now and then.
      if (hash(i, k + 6) < 0.08) parts.push(shell(p0, P(0.03, 0.019, 0.004), "jute-leaf", { yaw: az + hash(i, k + 7) * 2, roll: (hash(i, k + 8) - 0.5) * 0.6 }));
      if (row.hang > 0) {
        // Its end, hanging: down, a little out from the netting (and from overhead, foreshortened to a fringe).
        const out = 0.3 + 0.2 * hash(i, k + 5);
        const h = norm([s1.n[0] * out, s1.n[1] * out, -1]);
        const l = len * row.hang;
        parts.push(ribbon(p1, P(p1.x + h[0] * l, p1.y + h[1] * l, p1.z + h[2] * l), norm([s1.n[0], s1.n[1], 0.35]), w * 0.9, w * 0.55, tone));
      }
    }
  });
  return parts;
}

/** The netting: a mound of lumps over `c` (radii `r`), the deep tone between the ribbons. */
const lumps = (c: Point3, r: Point3, k: number): PartDef[] => [
  shell(c, P(r.x * 0.94, r.y * 0.95, r.z * 0.94), "jute-dark"),
  ...[0, 1, 2].map((i) => {
    const a = hash(i, k + 20) * 6.28;
    return shell(P(c.x + Math.cos(a) * r.x * 0.35, c.y + Math.sin(a) * r.y * 0.4, c.z + r.z * 0.3), P(r.x * 0.55, r.y * 0.45, r.z * 0.7), i === 1 ? "jute-deep" : "jute-mid");
  }),
];

/** The hood (the head's frame): its netting, strips falling from the crown all round the head, short over the face. */
function hood(): PartDef[] {
  const c = P(-0.025, 0, 0.02);
  const r = P(0.13, 0.124, 0.12);
  const rows: Row[] = [
    { el: 0.15, n: 8, len: [0.12, 0.17], hang: 0.6 },
    { el: 0.65, n: 8, len: [0.12, 0.16], hang: 0.35 },
    { el: 1.15, n: 6, len: [0.1, 0.13], hang: 0.1 },
  ];
  return [...lumps(c, r, 1), ...draped(c, r, rows, 0, Math.PI * 2, 1, 0.55)];
}

/**
 * The mantle (the chest's frame): its netting over the shoulders and down the back, wider than the body; strips draped
 * over it, longer down the back than over the chest.
 */
function mantle(front: boolean): PartDef[] {
  const c = P(front ? 0.0 : -0.04, 0, 0.07);
  const r = P(0.205, 0.3, 0.235);
  const rows: Row[] = front
    ? [
        { el: 0.3, n: 7, len: [0.14, 0.2], hang: 0.45 },
        { el: 0.7, n: 7, len: [0.15, 0.2], hang: 0.25 },
        { el: 1.05, n: 6, len: [0.13, 0.18], hang: 0.1 },
        { el: 1.35, n: 4, len: [0.12, 0.16], hang: 0 },
      ]
    : [
        { el: 0.2, n: 8, len: [0.26, 0.38], hang: 0.4 },
        { el: 0.6, n: 8, len: [0.26, 0.36], hang: 0.25 },
        { el: 0.98, n: 7, len: [0.22, 0.3], hang: 0.1 },
        { el: 1.3, n: 4, len: [0.18, 0.24], hang: 0 },
      ];
  return [...lumps(c, r, front ? 2 : 3), ...draped(c, r, rows, front ? -Math.PI / 2 : Math.PI / 2, front ? Math.PI / 2 : Math.PI * 1.5, front ? 2 : 3)];
}

/** The skirt (the pelvis's frame): a band at the belt, long strips from it down to the knees all round, short ones over the band. */
function skirt(): PartDef[] {
  const parts: PartDef[] = [shell(P(0, 0, -0.04), P(0.17, 0.22, 0.075), "jute-deep")];
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (hash(i, 31) - 0.5) * 0.25;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const len = 0.22 + 0.14 * hash(i, 32);
    const out: V = norm([c, s, 0.6]);
    // (Wide and overlapping: a shaggy skirt, not a fan of strips, when the hips tip down in a crouch.)
    parts.push(...fringe(P(c * 0.17, s * 0.22, -0.02 - 0.03 * hash(i, 33)), P(c * (0.19 + 0.04 * hash(i, 34)), s * (0.25 + 0.04 * hash(i, 34)), -0.02 - len), out, i, 4, 1.5));
  }
  return [...parts, ...draped(P(0, 0, -0.04), P(0.17, 0.22, 0.075), [{ el: 0.5, n: 9, len: [0.08, 0.1], hang: 0 }], 0, Math.PI * 2, 8)];
}

/** A limb's wrap (the bone's frame: x along it, z its outer face) from `x0` to `x1`, `r` round: netting and ribbons. */
function wrap(x0: number, x1: number, r: number, n: number, k: number): PartDef[] {
  const c = P((x0 + x1) / 2, 0, 0.012);
  const rr = P((x1 - x0) / 2 + 0.02, r, r);
  const parts: PartDef[] = [shell(c, P(rr.x * 0.95, r * 0.95, r * 0.95), "jute-dark")];
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    const a = (hash(i, k + 1) - 0.5) * 2.6;
    const nrm: V = [0, Math.sin(a), Math.cos(a)];
    const from = P(x, nrm[1] * (r + 0.006), 0.012 + nrm[2] * (r + 0.006));
    const l = 0.07 + 0.06 * hash(i, k + 3);
    const w = 0.02 + 0.014 * hash(i, k + 10);
    // Along the bone toward the hand, falling off its side.
    const dy = nrm[1] * 0.5 + (hash(i, k + 6) - 0.5) * 0.6;
    parts.push(ribbon(from, P(from.x + l, from.y + dy * l, from.z + (nrm[2] - 0.8) * l * 0.5), nrm, w, w * 0.75, toneOf(i, k)));
    if (i % 4 === 3) parts.push(...fringe(from, P(from.x + 0.05, from.y + nrm[1] * 0.12, from.z - 0.1), nrm, i, k + 50));
  }
  return parts;
}

const SLEEVE: ModelDef = { id: "armour-ghillie-sleeve-r", dressed: true, parts: wrap(0.02, 0.29, 0.068, 18, 5) };
const CUFF: ModelDef = { id: "armour-ghillie-forearm-r", dressed: true, parts: wrap(0.02, 0.22, 0.056, 12, 6) };
const LEG: ModelDef = { id: "armour-ghillie-thigh-r", dressed: true, parts: wrap(0.04, 0.4, 0.085, 18, 7) };
const SHIN: ModelDef = { id: "armour-ghillie-shin-r", dressed: true, parts: wrap(0.04, 0.36, 0.07, 14, 8) };

export const GHILLIE_MODELS: readonly ModelDef[] = [
  { id: "armour-ghillie-hood", dressed: true, parts: hood() },
  { id: "armour-ghillie-mantle-back", dressed: true, parts: mantle(false) },
  { id: "armour-ghillie-mantle-front", dressed: true, parts: mantle(true) },
  { id: "armour-ghillie-skirt", dressed: true, parts: skirt() },
  SLEEVE,
  mirrorModel(SLEEVE, "armour-ghillie-sleeve-l"),
  CUFF,
  mirrorModel(CUFF, "armour-ghillie-forearm-l"),
  LEG,
  mirrorModel(LEG, "armour-ghillie-thigh-l"),
  SHIN,
  mirrorModel(SHIN, "armour-ghillie-shin-l"),
  // The side's tag: two short ribbons knotted at the left shoulder.
  {
    id: "armour-ghillie-tag",
    dressed: true,
    parts: [seg(P(0.02, -0.21, 0.24), P(0.09, -0.25, 0.16), { mat: "team-band", w: 0.012, w1: 0.008, h: 0.003, round: 0.004 }), seg(P(0.0, -0.21, 0.24), P(0.04, -0.27, 0.15), { mat: "team-band", w: 0.012, w1: 0.008, h: 0.003, round: 0.004 }), shell(P(0.01, -0.21, 0.245), P(0.015, 0.015, 0.01), "team-band")],
  },
];

export const GHILLIE_LOOK: ArmourLook = {
  id: "ghillie-suit",
  // The shoulder lamp up through the strips.
  lamp: P(0, 0, 0.06),
  suit: "suit-ghillie",
  hood: true,
  bulk: 1.3,
  pieces: [
    { model: "armour-ghillie-shin-r", on: "shinR", paint: "ground", sway: 0.2 },
    { model: "armour-ghillie-shin-l", on: "shinL", paint: "ground", sway: 0.2 },
    { model: "armour-ghillie-thigh-r", on: "thighR", paint: "ground", sway: 0.3 },
    { model: "armour-ghillie-thigh-l", on: "thighL", paint: "ground", sway: 0.3 },
    { model: "armour-ghillie-skirt", on: "pelvis", paint: "ground", sway: 0.5 },
    { model: "armour-ghillie-mantle-front", on: "chest", paint: "ground", sway: 0.3, hang: 0.6 },
    { model: "armour-ghillie-mantle-back", on: "chest", paint: "ground", sway: 0.35, hang: 0.6 },
    { model: "armour-ghillie-forearm-r", on: "forearmR", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-forearm-l", on: "forearmL", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-sleeve-r", on: "upperArmR", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-sleeve-l", on: "upperArmL", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-tag", on: "chest", sway: 0.3 },
    { model: "armour-ghillie-hood", on: "head", paint: "ground", sway: 0.25 },
  ],
  ghillie: { settle: 1.4, shade: 0.94 },
};

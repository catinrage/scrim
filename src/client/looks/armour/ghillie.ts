/**
 * The ghillie suit: a shaggy cloak of jute over a drab field suit (suits.ts `suit-ghillie`) that breaks the body's
 * outline — from overhead a lumpy mound, mottled, its edge ragged. A hood falls round the head, a mantle over the
 * shoulders and down the back wider than the body, a skirt from the belt to the knees, the arms wrapped to the
 * wrists and the legs to the boots. Each is a netting of lumps (darker, the depth between the strips) under flat ribbons of jute laid over it as
 * they fall: most short and flush (the mottle), some long, hanging off the netting's edge (the outline's shag), a leaf
 * scrap here and there. Every ribbon is painted with the ground the wearer stands on (the pieces' `ground` paint:
 * client/armour-wear.ts — sand, dry earth, stone, gravel, snow), in five tones; they hang loose and sway (lagging the
 * body, moving in the wind); burning, they char and glow (the dressed models' scorch and embers). The side's colour
 * is a short tag tied at the left shoulder.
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

type V = [number, number, number];
const norm = (v: V): V => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * A flat ribbon from `a` to `b`, `w` → `w1` wide (halves), its face toward `n` (the model turn's roll that lays a
 * seg's plane on it: rig/armour-frames.ts turnAxes).
 */
function ribbon(a: Point3, b: Point3, n: V, w: number, w1: number, mat: MaterialId): PartDef {
  const t = norm([b.x - a.x, b.y - a.y, b.z - a.z]);
  const yaw = Math.atan2(t[1], t[0]);
  const pitch = Math.atan2(t[2], Math.hypot(t[0], t[1]));
  const r0: V = [-Math.sin(yaw), Math.cos(yaw), 0];
  const u0: V = [-Math.cos(yaw) * Math.sin(pitch), -Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch)];
  // The face's normal square to the ribbon; never down (seen from overhead, a ribbon shows its face).
  const d = dot(n, t);
  let m = norm([n[0] - t[0] * d, n[1] - t[1] * d, n[2] - t[2] * d]);
  if (dot(m, u0) < -0.2 && m[2] < 0) m = [-m[0], -m[1], -m[2]];
  return seg(a, b, { mat, w, w1, h: 0, round: Math.min(w, w1) * 0.9, bevel: 0.006, roll: Math.atan2(-dot(r0, m), dot(u0, m)) });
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

/**
 * Ribbons over an ellipsoid of netting (centre `c`, radii `r`): `n` of them, each from a spot on its surface in the
 * half `half` asks (its front, x > 0, its back, or all of it), lying over it as they fall — down its slope, turned a
 * little each way —; every `every`-th a long one hanging off past the netting's edge, a little out. `len`: the short
 * ones' and the long ones' lengths (m); `k`: the layer (for the hash); `low`: how far down its side the spots go (rad).
 */
function tied(c: Point3, r: Point3, n: number, half: "front" | "back" | "all", len: readonly [number, number], k: number, low = 0.15, every = 4): PartDef[] {
  const parts: PartDef[] = [];
  for (let i = 0; i < n; i++) {
    // Spread over the surface: azimuth by the golden angle, elevation from the crown down to `low`.
    const u = (i + 0.5) / n;
    let a = i * 2.39996 + hash(i, k + 1) * 0.4;
    if (half !== "all") a = (half === "front" ? -0.5 : 0.5) * Math.PI + (((a % 6.283) + 6.283) % 6.283) / 2;
    const el = 1.45 - u * (1.45 - low) + (hash(i, k + 2) - 0.5) * 0.15;
    const e: V = [Math.cos(el) * Math.cos(a), Math.cos(el) * Math.sin(a), Math.sin(el)];
    const nrm = norm([e[0] / r.x, e[1] / r.y, e[2] / r.z]);
    // Down the slope (a little out), turned about the normal: jute falls every which way.
    const down: V = [nrm[0] * 0.5, nrm[1] * 0.5, -1];
    const dd = dot(down, nrm);
    let tan = norm([down[0] - nrm[0] * dd, down[1] - nrm[1] * dd, down[2] - nrm[2] * dd]);
    const spin = (hash(i, k + 6) - 0.5) * 2.2;
    const bi = cross(nrm, tan);
    tan = norm([tan[0] * Math.cos(spin) + bi[0] * Math.sin(spin), tan[1] * Math.cos(spin) + bi[1] * Math.sin(spin), tan[2] * Math.cos(spin) + bi[2] * Math.sin(spin)]);
    const long = i % every === every - 1;
    const lift = 0.008 + 0.01 * u + 0.004 * hash(i, k + 4);
    const from = P(c.x + r.x * e[0] + nrm[0] * lift, c.y + r.y * e[1] + nrm[1] * lift, c.z + r.z * e[2] + nrm[2] * lift);
    if (long) {
      const l = len[1] * (0.75 + 0.35 * hash(i, k + 3));
      const out = 0.04 + 0.08 * hash(i, k + 5);
      parts.push(...fringe(from, P(from.x + (tan[0] + nrm[0] * out) * l, from.y + (tan[1] + nrm[1] * out) * l, from.z + (tan[2] + nrm[2] * out) * l - 0.035), nrm, i, k));
    } else {
      const l = len[0] * (0.65 + 0.7 * hash(i, k + 3));
      const w = 0.024 + 0.018 * hash(i, k + 10);
      parts.push(ribbon(from, P(from.x + tan[0] * l, from.y + tan[1] * l, from.z + tan[2] * l), nrm, w, w * (0.7 + 0.2 * hash(i, k + 12)), toneOf(i, k)));
    }
    // A leaf scrap caught in it now and then.
    if (hash(i, k + 11) < 0.12) parts.push(shell(from, P(0.032, 0.02, 0.004), "jute-leaf", { yaw: hash(i, k + 13) * 6.28, roll: (hash(i, k + 14) - 0.5) * 0.8 }));
  }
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

/** The hood (the head's frame): its netting, ribbons all over it falling round the head. */
function hood(): PartDef[] {
  const c = P(-0.025, 0, 0.02);
  const r = P(0.13, 0.124, 0.12);
  return [...lumps(c, r, 1), ...tied(c, r, 34, "all", [0.075, 0.19], 1, -0.15)];
}

/** The mantle (the chest's frame): its netting over the shoulders and down the back, wider than the body; ribbons over it. */
function mantle(front: boolean): PartDef[] {
  const c = P(front ? 0.0 : -0.04, 0, 0.07);
  const r = P(0.205, 0.3, 0.235);
  return [...lumps(c, r, front ? 2 : 3), ...tied(c, r, front ? 40 : 44, front ? "front" : "back", [0.1, 0.24], front ? 2 : 3, 0.15, 5)];
}

/** The skirt (the pelvis's frame): a band at the belt, long strips from it down to the knees all round, short ones over the band. */
function skirt(): PartDef[] {
  const parts: PartDef[] = [shell(P(0, 0, -0.04), P(0.17, 0.22, 0.075), "jute-deep")];
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (hash(i, 31) - 0.5) * 0.25;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const len = 0.22 + 0.14 * hash(i, 32);
    const out: V = norm([c, s, 0.6]);
    // (Wide and overlapping: a shaggy skirt, not a fan of strips, when the hips tip down in a crouch.)
    parts.push(...fringe(P(c * 0.17, s * 0.22, -0.02 - 0.03 * hash(i, 33)), P(c * (0.2 + 0.05 * hash(i, 34)), s * (0.26 + 0.05 * hash(i, 34)), -0.02 - len), out, i, 4, 1.5));
  }
  return [...parts, ...tied(P(0, 0, -0.04), P(0.17, 0.22, 0.075), 12, "all", [0.07, 0.07], 8, 0.2, 99)];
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
  suit: "suit-ghillie",
  hood: true,
  bulk: 1.3,
  pieces: [
    { model: "armour-ghillie-shin-r", on: "shinR", paint: "ground", sway: 0.2 },
    { model: "armour-ghillie-shin-l", on: "shinL", paint: "ground", sway: 0.2 },
    { model: "armour-ghillie-thigh-r", on: "thighR", paint: "ground", sway: 0.3 },
    { model: "armour-ghillie-thigh-l", on: "thighL", paint: "ground", sway: 0.3 },
    { model: "armour-ghillie-skirt", on: "pelvis", paint: "ground", sway: 0.5 },
    { model: "armour-ghillie-mantle-front", on: "chest", paint: "ground", sway: 0.3 },
    { model: "armour-ghillie-mantle-back", on: "chest", paint: "ground", sway: 0.35 },
    { model: "armour-ghillie-forearm-r", on: "forearmR", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-forearm-l", on: "forearmL", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-sleeve-r", on: "upperArmR", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-sleeve-l", on: "upperArmL", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-tag", on: "chest", sway: 0.3 },
    { model: "armour-ghillie-hood", on: "head", paint: "ground", sway: 0.25 },
  ],
  ghillie: { settle: 1.4, shade: 0.88 },
};

/**
 * The ghillie suit: a shaggy cloak of jute strips and leaf scraps over a drab field suit (suits.ts `suit-ghillie`), that
 * breaks the body's outline — a hood whose strips fall round the head, a mantle over the shoulders and down the back
 * wider than the body, a skirt of strips from the belt to the knees, strips down the arms. Every strip is painted with
 * the ground the wearer stands on (the pieces' `ground` paint: client/armour-wear.ts — sand, dry earth, stone, gravel,
 * snow), in four tones; the strips hang loose and sway (lagging the body, moving in the wind); burning, they char and
 * glow (the dressed models' scorch and embers). The side's colour is a short tag tied at the left shoulder.
 *
 * The strips are laid by a fixed hash of their number: the same shag every time, on every machine.
 */
import type { ModelDef, PartDef, Point3 } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seg, shell } from "./kit";
import type { ArmourLook } from "./types";

/** A number in [0, 1) for strip `i` of layer `k`: fixed, scattered. */
const hash = (i: number, k: number): number => {
  const h = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

const TONES = ["jute-light", "jute-mid", "jute-dark", "jute-leaf", "jute-mid", "jute-light", "jute-dark"] as const;

/**
 * A strip from `a` toward `b`, `i` its number (its tone and its width): in two lengths with a kink between them (jute
 * hangs crumpled, not straight), a leaf scrap at its end now and then.
 */
function strip(a: Point3, b: Point3, i: number, k: number): PartDef[] {
  const tone = TONES[Math.floor(hash(i, k + 7) * TONES.length)]!;
  const w = 0.016 + 0.014 * hash(i, k + 10);
  // The kink: part way along, pushed aside and down a little.
  const t = 0.45 + 0.2 * hash(i, k + 8);
  const side = (hash(i, k + 9) - 0.5) * 0.06;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const m = P(a.x + dx * t - dy * side * 4, a.y + dy * t + dx * side * 4, a.z + (b.z - a.z) * t - 0.012);
  const roll = (hash(i, k + 5) - 0.5) * 1.1;
  const out = [seg(a, m, { mat: tone, w, w1: w * 0.85, h: 0.004, round: 0.005, bevel: 0.002, roll }), seg(m, b, { mat: tone, w: w * 0.85, w1: w * 0.45, h: 0.0035, round: 0.004, bevel: 0.002, roll: -roll * 0.7 })];
  if (hash(i, k + 11) < 0.22) out.push(shell(b, P(0.034, 0.022, 0.005), "jute-leaf", { yaw: hash(i, k + 13) * 6.28, roll: (hash(i, k + 14) - 0.5) * 0.8 }));
  return out;
}

/**
 * Strips tied over an ellipsoid of netting (centre `c`, radii `r`): `n` of them, each from a spot on its surface in the
 * half `half` asks (its front, x > 0, or its back; or all of it), lying over the netting as it falls — down its slope
 * and a little out — `len` m long, past its edge where the netting turns under: from overhead the netting is all
 * strips, and its outline shag. `k`: the layer (for the hash). `low`: how far down its side the spots go (rad).
 */
function tied(c: Point3, r: Point3, n: number, half: "front" | "back" | "all", len: readonly [number, number], k: number, low = 0.15): PartDef[] {
  const parts: PartDef[] = [];
  for (let i = 0; i < n; i++) {
    // Spread over the surface: azimuth by the golden angle, elevation from the crown down to `low`.
    const u = (i + 0.5) / n;
    let a = i * 2.39996 + hash(i, k + 1) * 0.4;
    if (half !== "all") a = (half === "front" ? -0.5 : 0.5) * Math.PI + (((a % 6.283) + 6.283) % 6.283) / 2;
    const el = 1.45 - u * (1.45 - low) + (hash(i, k + 2) - 0.5) * 0.15;
    const ex = Math.cos(el) * Math.cos(a);
    const ey = Math.cos(el) * Math.sin(a);
    const ez = Math.sin(el);
    const sp = P(c.x + r.x * ex, c.y + r.y * ey, c.z + r.z * ez);
    // The surface's normal there, and the way down its slope (a little out).
    let nx = ex / r.x;
    let ny = ey / r.y;
    let nz = ez / r.z;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const dx = nx * 0.5;
    const dy = ny * 0.5;
    const dz = -1;
    const d = dx * nx + dy * ny + dz * nz;
    let tx = dx - nx * d;
    let ty = dy - ny * d;
    let tz = dz - nz * d;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    // Turned about the normal a little each way: jute falls every which way.
    const spin = (hash(i, k + 6) - 0.5) * 2.4;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    const bx = ny * tz - nz * ty;
    const by = nz * tx - nx * tz;
    const bz = nx * ty - ny * tx;
    tx = tx * cs + bx * sn;
    ty = ty * cs + by * sn;
    tz = tz * cs + bz * sn;
    // Most short shreds lying flush; every fourth a long strip hanging off (the outline's shag).
    const long = i % 4 === 3;
    const l = long ? len[1] * (0.85 + 0.3 * hash(i, k + 3)) : len[0] * (0.7 + 0.6 * hash(i, k + 3));
    const lift = 0.01 + 0.006 * hash(i, k + 4);
    const from = P(sp.x + nx * lift, sp.y + ny * lift, sp.z + nz * lift);
    const out = long ? 0.1 + 0.12 * hash(i, k + 5) : 0.02 * hash(i, k + 5);
    parts.push(...strip(from, P(from.x + (tx + nx * out) * l, from.y + (ty + ny * out) * l, from.z + (tz + nz * out) * l), i, k));
  }
  return parts;
}

/** The hood (the head's frame): its netting, strips tied all over it falling round the head (the face's side shorter). */
function hood(): PartDef[] {
  const c = P(-0.025, 0, 0.02);
  const r = P(0.128, 0.122, 0.118);
  return [shell(c, P(r.x * 0.96, r.y * 0.96, r.z * 0.96), "jute-mid"), ...tied(c, r, 23, "all", [0.075, 0.2], 1, -0.1)];
}

/** The mantle (the chest's frame): its netting over the shoulders and down the back, wider than the body; strips over it. */
function mantle(front: boolean): PartDef[] {
  const c = P(-0.02, 0, 0.07);
  const r = P(0.205, 0.295, 0.232);
  return [shell(P(c.x + (front ? 0.02 : -0.02), 0, c.z), P(r.x * 0.95, r.y * 0.97, r.z * 0.96), "jute-mid"), ...tied(c, r, front ? 25 : 29, front ? "front" : "back", [0.09, 0.27], front ? 2 : 3)];
}

/** The skirt (the pelvis's frame): a band at the belt, strips from it down to the knees, all round. */
function skirt(): PartDef[] {
  const parts: PartDef[] = [shell(P(0, 0, -0.04), P(0.17, 0.22, 0.075), "jute-dark")];
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (hash(i, 31) - 0.5) * 0.25;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const len = 0.26 + 0.16 * hash(i, 32);
    parts.push(...strip(P(c * 0.165, s * 0.215, -0.03 - 0.03 * hash(i, 33)), P(c * (0.2 + 0.05 * hash(i, 34)), s * (0.26 + 0.05 * hash(i, 34)), -0.03 - len), i, 4));
  }
  return parts;
}

/** The right sleeve (the upper arm's frame: x down the bone, z out): strips down its outer face. */
function sleeve(): PartDef[] {
  const parts: PartDef[] = [];
  for (let i = 0; i < 12; i++) {
    const x = 0.03 + (i / 12) * 0.26;
    const y = (hash(i, 41) - 0.5) * 0.09;
    parts.push(...strip(P(x, y, 0.055), P(x + 0.06 + 0.05 * hash(i, 42), y * 1.8, 0.085 + 0.05 * hash(i, 43)), i, 5));
  }
  return parts;
}

const SLEEVE: ModelDef = { id: "armour-ghillie-sleeve-r", dressed: true, parts: sleeve() };

export const GHILLIE_MODELS: readonly ModelDef[] = [
  { id: "armour-ghillie-hood", dressed: true, parts: hood() },
  { id: "armour-ghillie-mantle-back", dressed: true, parts: mantle(false) },
  { id: "armour-ghillie-mantle-front", dressed: true, parts: mantle(true) },
  { id: "armour-ghillie-skirt", dressed: true, parts: skirt() },
  SLEEVE,
  mirrorModel(SLEEVE, "armour-ghillie-sleeve-l"),
  // The side's tag: two short ribbons knotted at the left shoulder.
  {
    id: "armour-ghillie-tag",
    dressed: true,
    parts: [seg(P(0.02, -0.21, 0.2), P(0.09, -0.25, 0.12), { mat: "team-band", w: 0.012, w1: 0.008, h: 0.003, round: 0.004 }), seg(P(0.0, -0.21, 0.2), P(0.04, -0.27, 0.11), { mat: "team-band", w: 0.012, w1: 0.008, h: 0.003, round: 0.004 }), shell(P(0.01, -0.21, 0.205), P(0.015, 0.015, 0.01), "team-band")],
  },
];

export const GHILLIE_LOOK: ArmourLook = {
  id: "ghillie-suit",
  suit: "suit-ghillie",
  hood: true,
  bulk: 1.3,
  pieces: [
    { model: "armour-ghillie-skirt", on: "pelvis", paint: "ground", sway: 0.5 },
    { model: "armour-ghillie-mantle-front", on: "chest", paint: "ground", sway: 0.3 },
    { model: "armour-ghillie-mantle-back", on: "chest", paint: "ground", sway: 0.35 },
    { model: "armour-ghillie-sleeve-r", on: "upperArmR", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-sleeve-l", on: "upperArmL", paint: "ground", sway: 0.4 },
    { model: "armour-ghillie-tag", on: "chest", sway: 0.3 },
    { model: "armour-ghillie-hood", on: "head", paint: "ground", sway: 0.25 },
  ],
  ghillie: { settle: 1.4, shade: 0.88 },
};

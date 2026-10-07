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

const TONES = ["jute-light", "jute-mid", "jute-dark", "jute-leaf", "jute-mid", "jute-light"] as const;

/** A strip from `a` toward `b`, `i` its number (its tone and its width), a leaf scrap at its end now and then. */
function strip(a: Point3, b: Point3, i: number, k: number): PartDef[] {
  const tone = TONES[Math.floor(hash(i, k + 7) * TONES.length)]!;
  const out = [seg(a, b, { mat: tone, w: 0.013 + 0.01 * hash(i, k + 3), w1: 0.007, h: 0.004, round: 0.005, bevel: 0.002, roll: (hash(i, k + 5) - 0.5) * 0.8 })];
  if (hash(i, k + 11) < 0.3) out.push(shell(b, P(0.03, 0.02, 0.005), "jute-leaf", { yaw: hash(i, k + 13) * 6.28 }));
  return out;
}

/** The hood (the head's frame): its base, and strips from the crown falling round the head (short over the face). */
function hood(): PartDef[] {
  const parts: PartDef[] = [shell(P(-0.02, 0, 0.02), P(0.13, 0.125, 0.12), "jute-dark")];
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (hash(i, 1) - 0.5) * 0.3;
    const front = Math.max(0, Math.cos(a));
    const reach = 0.19 + 0.08 * hash(i, 2) - 0.07 * front;
    const fall = -0.05 - 0.12 * hash(i, 4) - 0.1 * (1 - front);
    const ring = 0.03 + 0.07 * hash(i, 5);
    parts.push(...strip(P(Math.cos(a) * ring - 0.02, Math.sin(a) * ring, 0.13 - ring * 0.4), P(Math.cos(a) * reach - 0.02, Math.sin(a) * reach, fall), i, 1));
  }
  return parts;
}

/**
 * The mantle (the chest's frame): its base, wider than the body, over the shoulders and down the back, and strips
 * out of its surface falling outward and down. `front`: the half ahead of the shoulders (x > 0), else the back.
 */
function mantle(front: boolean): PartDef[] {
  // The netting the strips are tied to, hugging the shoulders and the back (under them: from overhead, only where they part).
  const parts: PartDef[] = [shell(P(front ? 0.03 : -0.04, 0, 0.06), P(0.19, 0.285, 0.235), "jute-dark")];
  const rows = 3;
  const cols = 15;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      // Round the mantle (its front half or its back half), from the shoulders' top down to its hem: each strip tied
      // there falls outward and down, past the body's outline.
      const a = (front ? -0.5 : 0.5) * Math.PI + ((c + 0.5 + (hash(i, 21) - 0.5) * 0.7) / cols) * Math.PI;
      const t = (r + 0.25 + hash(i, 22) * 0.5) / rows;
      const el = 1.15 - t * 1.05;
      const nx = Math.cos(a) * Math.cos(el);
      const ny = Math.sin(a) * Math.cos(el);
      const nz = Math.sin(el);
      const at = P(-0.02 + nx * 0.2, ny * 0.29, 0.07 + nz * 0.23);
      const len = 0.17 + 0.13 * hash(i, 23);
      const out = 0.55 + 0.35 * hash(i, 24);
      parts.push(...strip(at, P(at.x + nx * len * out, at.y + ny * len * out * 1.1, at.z - len * (0.75 - nz * 0.35)), i, front ? 2 : 3));
    }
  }
  return parts;
}

/** The skirt (the pelvis's frame): a band at the belt, strips from it down to the knees, all round. */
function skirt(): PartDef[] {
  const parts: PartDef[] = [shell(P(0, 0, -0.04), P(0.17, 0.22, 0.075), "jute-dark")];
  const n = 30;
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

/**
 * The Tesla Coil's models (the model atlas, P7b; life size) and the two materials they bring: copper, and a glow
 * that burns with its charge.
 *
 * - **What stands** (`COIL_BASE`): a grey cabinet on rubber feet, a ring of its side's colour on its top; on it the
 *   primary — three turns of copper tube, wider as they rise — round the foot of the secondary: a tall column wound
 *   with copper wire between two white insulators; round it, at a man's chest, the strike rail — a steel ring on
 *   three black posts —; on the cabinet's side the breaker's box with its lamp and its red lever, and two fat
 *   cables off to the ground. Written in the order it goes up.
 * - **Its top** (`COIL_TOP`: the mount's item model — it turns with the bolt's bearing, and is the same all round):
 *   the toroid, polished, on its neck; its hub; and over the hub the breakout ball, which glows as the charge
 *   gathers (`anim` light).
 * - **Its wreck**: the cabinet burst, the column snapped in two and down, the toroid dented in the dirt, the strike
 *   rail sprung, the primary's turns thrown about.
 *
 * Frames: the base's origin on the floor under the column, x along the building's facing, y right, z up (m); the
 * top's at the toroid's middle (COIL_TOP_Z up): the sim's bolt leaves its rim.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { DRAW_SCALE } from "../../rig/space";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { MaterialDef, ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r, g, b];

export const COIL_MATERIALS: readonly MaterialDef[] = [
  // Copper: a coil's windings and its primary's tube — warm, bright where it is rubbed.
  { id: "coil-copper", albedo: rgb(0.62, 0.3, 0.13), spec: 1.1, gloss: 70, finish: "metal", wear: 0.3, wearTo: rgb(0.95, 0.62, 0.36), glow: rgb(0, 0, 0), grain: 320 },
  // What gathers at a coil's top: dark glass that burns violet-blue with the part's `light` channel (its charge).
  { id: "coil-glow", albedo: rgb(0.1, 0.12, 0.3), spec: 1.2, gloss: 90, finish: "glass", wear: 0, wearTo: rgb(0.1, 0.12, 0.3), glow: rgb(1.5, 2.3, 6.5), grain: 0 },
];

/** The toroid's middle (m over the floor): where the top's origin is drawn; its radius to its rim (m): where a bolt leaves. */
export const COIL_TOP_Z = 1.8;
export const COIL_RIM = 0.32;
/** The cabinet's top, and the column's ends (m). */
const CABINET = 0.26;
const COLUMN = { z0: 0.34, z1: 1.58, r: 0.1 } as const;
/** The strike rail: its radius and its height (m). */
const RAIL = { r: 0.42, z: 1.02 } as const;

/** A part standing on end: a tube of radius `r` from `z0` to `z1` over (x, y), its pattern round it. */
const standing = (x: number, y: number, z0: number, z1: number, r: number, mat: string, o: { detail?: "ribs"; n?: number } = {}): PartDef => ({
  ...tube(-(z1 - z0) / 2, (z1 - z0) / 2, { mat, r, solid: true, bevel: 0.004, turn: { pitch: Math.PI / 2 }, ...o }),
  at: P(x, y, (z0 + z1) / 2),
});

export const COIL_BASE: ModelDef = {
  id: "tesla-coil",
  vehicle: true,
  parts: [
    // The cabinet on its feet, its side's ring on its top.
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => disc(P(sx * 0.3, sy * 0.3, 0.02), { mat: "rubber", r: 0.06, h: 0.02, bevel: 0.006 }))),
    box(-0.36, 0.36, { mat: "paint-grey", w: 0.36, h: 0.11, z: 0.15, bevel: 0.02 }),
    ring(P(0, 0, CABINET + 0.012), { mat: "livery", r: 0.325, tube: 0.022 }),
    // The primary: three turns of copper tube, wider as they rise.
    ring(P(0, 0, CABINET + 0.05), { mat: "coil-copper", r: 0.17, tube: 0.017 }),
    ring(P(0, 0, CABINET + 0.085), { mat: "coil-copper", r: 0.22, tube: 0.017 }),
    ring(P(0, 0, CABINET + 0.12), { mat: "coil-copper", r: 0.27, tube: 0.017 }),
    // The secondary between its insulators.
    disc(P(0, 0, COLUMN.z0 - 0.03), { mat: "ceramic", r: 0.135, h: 0.03, bevel: 0.01 }),
    standing(0, 0, COLUMN.z0, COLUMN.z1, COLUMN.r, "coil-copper", { detail: "ribs", n: 46 }),
    disc(P(0, 0, COLUMN.z1 + 0.025), { mat: "ceramic", r: 0.13, h: 0.025, bevel: 0.01 }),
    // The strike rail: three posts and the ring on them.
    ...[0, 1, 2].map((i) => {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 3;
      return post(Math.cos(a) * RAIL.r, Math.sin(a) * RAIL.r, CABINET - 0.04, RAIL.z, 0.013, "paint-black");
    }),
    ring(P(0, 0, RAIL.z), { mat: "steel", r: RAIL.r, tube: 0.015 }),
    // The breaker's box on the cabinet's side: its lamp, its lever; the cables off to the ground.
    box(-0.13, 0.13, { mat: "paint-black", w: 0.06, y: 0.42, h: 0.1, z: 0.2, bevel: 0.012 }),
    disc(P(-0.07, 0.42, 0.306), { mat: "led-red", r: 0.016, h: 0.006, anim: "light" }),
    rod(P(0.05, 0.42, 0.3), P(0.11, 0.45, 0.4), 0.014, "paint-red"),
    rod(P(-0.3, 0.36, 0.1), P(-0.62, 0.5, 0.025), 0.026, "rubber"),
    rod(P(-0.36, 0.24, 0.08), P(-0.66, 0.2, 0.025), 0.026, "rubber"),
  ],
};

/** The top's anchors, in the mounts' units (client/mounts.ts): its "muzzle" is its rim, the way its bolt goes. */
const ANCHORS: WeaponGeometry = { butt: -COIL_RIM / DRAW_SCALE.xy, muzzle: COIL_RIM / DRAW_SCALE.xy, bore: 0, support: null, port: P(0, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 };

export const COIL_TOP: ModelDef = {
  id: "tesla-top",
  vehicle: true,
  anchors: ANCHORS,
  parts: [
    // The neck down to the column's cap, the hub, the toroid.
    standing(0, 0, COLUMN.z1 + 0.05 - COIL_TOP_Z, -0.02, 0.035, "ceramic"),
    disc(P(0, 0, 0), { mat: "gunmetal", r: 0.17, h: 0.022, bevel: 0.006 }),
    ring(P(0, 0, 0), { mat: "steel", r: 0.235, tube: 0.085 }),
    // The breakout ball: it glows as the charge gathers.
    ball(P(0, 0, 0.075), { mat: "coil-glow", r: 0.072, anim: "light" }),
  ],
};

export const COIL_WRECK: ModelDef = {
  id: "tesla-coil-wreck",
  vehicle: true,
  parts: [
    // The cabinet burst open, a panel thrown.
    turned(P(0.02, -0.04, 0.12), 0.36, 0.36, 0.1, "paint-grey", { yaw: 0.2, roll: 0.1 }, { bevel: 0.02 }),
    turned(P(0.6, -0.34, 0.02), 0.2, 0.3, 0.012, "paint-grey", { yaw: 1.1 }, { bevel: 0.008 }),
    // The column snapped in two and down: its foot still in the cabinet, the rest across the ground.
    { ...tube(-0.22, 0.22, { mat: "coil-copper", r: COLUMN.r, solid: true, detail: "ribs", n: 14, turn: { yaw: 0.5, pitch: 0.9 } }), at: P(0.08, 0.05, 0.36) },
    { ...tube(-0.42, 0.42, { mat: "coil-copper", r: COLUMN.r, solid: true, detail: "ribs", n: 28, turn: { yaw: 0.7 } }), at: P(0.72, 0.62, 0.1) },
    disc(P(0.3, 0.3, 0.05), { mat: "ceramic", r: 0.13, h: 0.025, bevel: 0.01, turn: { roll: 0.5 } }),
    // The toroid dented, in the dirt beyond it.
    ring(P(1.22, 0.98, 0.07), { mat: "steel", r: 0.22, tube: 0.075 }),
    disc(P(1.22, 0.98, 0.03), { mat: "gunmetal", r: 0.16, h: 0.02, bevel: 0.006 }),
    // The strike rail sprung, a post down; the primary's turns thrown about.
    ring(P(-0.2, 0.16, 0.05), { mat: "steel", r: RAIL.r, tube: 0.015 }),
    rod(P(-0.4, -0.36, 0.03), P(-0.9, -0.5, 0.03), 0.013, "paint-black"),
    ring(P(-0.5, -0.62, 0.025), { mat: "coil-copper", r: 0.2, tube: 0.017 }),
    ring(P(0.44, -0.72, 0.025), { mat: "coil-copper", r: 0.26, tube: 0.017 }),
    // The breaker's box, a cable.
    turned(P(-0.16, 0.66, 0.06), 0.13, 0.06, 0.06, "paint-black", { yaw: 0.9, roll: 0.7 }, { bevel: 0.012 }),
    rod(P(-0.3, 0.36, 0.03), P(-0.74, 0.44, 0.025), 0.026, "rubber"),
  ],
};

export const COIL_MODELS: readonly ModelDef[] = [COIL_BASE, COIL_TOP, COIL_WRECK];

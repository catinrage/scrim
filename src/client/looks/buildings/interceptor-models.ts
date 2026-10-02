/**
 * The Interceptor's models (the model atlas, P7b; life size): a rotary gun under a white radome, on a pallet.
 *
 * - **What stands** (`INTERCEPTOR_BASE`): a steel pallet — two skids and their cross-members, a jack pad at each
 *   corner —, the pedestal's drum on it with the turntable's ring on top; behind it the ammunition drum lying
 *   across the pallet, olive with a yellow band, its feed chute climbing to the gun; the control box with its
 *   side's band and its lamp; two sandbags over a back corner. Written in the order it goes up.
 * - **What turns** (`INTERCEPTOR_CRADLE`, on the turntable, never pitched): the plate, the two arms of the yoke
 *   with its side's colour along their tops, the trunnions' caps, and — behind the gun, on its neck — the radome:
 *   a white dome, a dark band round its foot. It is what the thing is known by from the camera's height.
 * - **What pitches** (`INTERCEPTOR_GUN_MODEL`: the mount's item model, laid up at what it fires at): the gun's
 *   housing with its motor at the back, six barrels round their axis (`anim` spin: they turn as it fires, and glow
 *   when they have fired long) held by two clamps, the chute's mouth.
 * - **Its wreck**: the pallet sprung, the pedestal over, the radome split and lying, the barrels splayed, the drum
 *   burst, its rounds spilled.
 *
 * Frames: the base's origin on the floor under the pedestal, x along the building's facing, y right, z up (m); the
 * cradle's and the gun's on the trunnions (GUN_Z up), the gun's x along its barrels.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { DRAW_SCALE } from "../../rig/space";
import { ball, box, cluster, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** The trunnions' height (m over the floor): where the gun's origin is drawn; and its muzzle (m along the barrels). */
export const GUN_Z = 1.02;
export const GUN_MUZZLE = 0.76;
/** The turntable's top (m). */
const TABLE_Z = 0.7;
/** The radome: where its middle is (the cradle's frame), how wide and how tall (m, radii). */
const DOME = { x: -0.3, z: 0.34, r: 0.21, rz: 0.27 } as const;

/** A jack pad at a corner of the pallet. */
const pad = (x: number, y: number): PartDef[] => [disc(P(x, y, 0.014), { mat: "gunmetal", r: 0.07, h: 0.014, bevel: 0.004 }), post(x, y, 0.02, 0.13, 0.016, "steel")];

export const INTERCEPTOR_BASE: ModelDef = {
  id: "interceptor",
  vehicle: true,
  parts: [
    // The pallet: its pads, two skids along it, three members across.
    ...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => pad(sx * 0.42, sy * 0.42))),
    ...[-1, 1].map((side) => box(-0.46, 0.46, { mat: "paint-olive", w: 0.045, y: side * 0.34, h: 0.035, z: 0.1, bevel: 0.012 })),
    ...[-0.36, 0, 0.36].map((x) => turned(P(x, 0, 0.1), 0.34, 0.04, 0.03, "gunmetal", { yaw: Math.PI / 2 }, { bevel: 0.01 })),
    // The pedestal's drum, ribbed, and the turntable's ring on it.
    disc(P(0.04, 0, 0.4), { mat: "paint-grey", r: 0.23, h: 0.27, bevel: 0.03, detail: "ribs", n: 3 }),
    ring(P(0.04, 0, TABLE_Z - 0.02), { mat: "steel", r: 0.2, tube: 0.018 }),
    // The ammunition drum behind it, lying across the pallet: its yellow band, its end caps, the chute up to the gun.
    { ...tube(-0.3, 0.3, { mat: "paint-olive", r: 0.15, solid: true, bevel: 0.012, turn: { yaw: Math.PI / 2 } }), at: P(-0.33, 0, 0.29) },
    { ...tube(-0.04, 0.04, { mat: "paint-yellow", r: 0.153, solid: true, turn: { yaw: Math.PI / 2 } }), at: P(-0.33, 0.12, 0.29) },
    rod(P(-0.3, -0.2, 0.42), P(-0.06, -0.17, TABLE_Z + 0.02), 0.04, "rubber"),
    // The control box on the right: its side's band, its lamp, the cable into the pedestal.
    box(0.14, 0.38, { mat: "paint-grey", w: 0.07, y: 0.36, h: 0.11, z: 0.25, bevel: 0.014 }),
    box(0.137, 0.383, { mat: "livery", w: 0.073, y: 0.36, h: 0.024, z: 0.31, bevel: 0.006 }),
    disc(P(0.32, 0.36, 0.366), { mat: "led-red", r: 0.016, h: 0.006, anim: "light" }),
    rod(P(0.14, 0.33, 0.2), P(0.1, 0.2, 0.3), 0.012, "rubber"),
    // Two sandbags over the back left corner.
    ball(P(-0.42, -0.44, 0.075), { mat: "tan", r: 0.17, ry: 0.115, rz: 0.062, turn: { yaw: 0.6 } }),
    ball(P(-0.46, -0.4, 0.17), { mat: "sand", r: 0.16, ry: 0.11, rz: 0.058, turn: { yaw: 0.95 } }),
  ],
};

/** The cradle: what turns on the turntable and never pitches. Its origin on the trunnions. */
export const INTERCEPTOR_CRADLE: ModelDef = {
  id: "interceptor-cradle",
  vehicle: true,
  parts: [
    // The plate it turns on.
    disc(P(0, 0, TABLE_Z + 0.018 - GUN_Z), { mat: "gunmetal", r: 0.2, h: 0.018, bevel: 0.006 }),
    // The yoke's two arms, its side's colour along their tops; the trunnions' caps; the bar across their backs.
    ...[-1, 1].flatMap((side) => [
      box(-0.14, 0.1, { mat: "paint-olive", w: 0.02, y: side * 0.15, h: 0.17, z: -0.13, bevel: 0.012 }),
      box(-0.14, 0.1, { mat: "livery", w: 0.027, y: side * 0.15, h: 0.014, z: 0.052, bevel: 0.006 }),
      ball(P(0, side * 0.178, 0), { mat: "steel", r: 0.03 }),
    ]),
    turned(P(-0.16, 0, -0.06), 0.03, 0.17, 0.09, "paint-olive", {}, { bevel: 0.012 }),
    // The radome on its neck, behind the gun: the dark band round its foot, the white dome.
    rod(P(-0.2, 0, 0.0), P(DOME.x, 0, DOME.z - DOME.rz + 0.04), 0.05, "paint-olive"),
    disc(P(DOME.x, 0, DOME.z - DOME.rz + 0.07), { mat: "paint-black", r: DOME.r * 0.86, h: 0.03, bevel: 0.01 }),
    ball(P(DOME.x, 0, DOME.z), { mat: "paint-white", r: DOME.r, rz: DOME.rz }),
    // The laying motor on the right arm.
    box(-0.06, 0.06, { mat: "paint-black", w: 0.035, y: 0.21, h: 0.045, z: -0.02, bevel: 0.01 }),
  ],
};

/** The gun's anchors, in the mounts' units (client/mounts.ts): its muzzle along the barrels. */
const ANCHORS: WeaponGeometry = { butt: -0.3 / DRAW_SCALE.xy, muzzle: GUN_MUZZLE / DRAW_SCALE.xy, bore: 0, support: null, port: P(0, 0.1, -0.04), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 };

export const INTERCEPTOR_GUN_MODEL: ModelDef = {
  id: "interceptor-gun",
  vehicle: true,
  anchors: ANCHORS,
  parts: [
    // The housing between the trunnions, its side's stripe along its top; the motor at its back.
    box(-0.2, 0.2, { mat: "gunmetal", w: 0.085, h: 0.075, bevel: 0.014 }),
    box(-0.16, 0.16, { mat: "livery", w: 0.028, h: 0.006, z: 0.078, bevel: 0.003 }),
    tube(-0.31, -0.2, { mat: "steel", r: 0.055, solid: true, bevel: 0.008, detail: "ribs", n: 5 }),
    // Six barrels round their axis, and the two clamps that hold them.
    cluster(0.2, GUN_MUZZLE, { mat: "parkerized", count: 6, r: 0.015, radius: 0.042, solid: true, anim: "spin" }),
    tube(0.2, 0.26, { mat: "paint-black", r: 0.07, solid: true, bevel: 0.006 }),
    tube(0.46, 0.49, { mat: "gunmetal", r: 0.064, solid: true, bevel: 0.004 }),
    tube(GUN_MUZZLE - 0.05, GUN_MUZZLE - 0.02, { mat: "gunmetal", r: 0.064, solid: true, bevel: 0.004 }),
    // The chute's mouth under its left side.
    box(-0.08, 0.06, { mat: "paint-black", w: 0.03, y: -0.105, h: 0.04, z: -0.03, bevel: 0.008 }),
  ],
};

/** A spilled 20 mm round lying at (x, y), turned `yaw`. */
const spilled = (x: number, y: number, yaw: number): PartDef => ({ ...tube(-0.045, 0.045, { mat: "brass", r: 0.012, solid: true, turn: { yaw } }), at: P(x, y, 0.012) });

export const INTERCEPTOR_WRECK: ModelDef = {
  id: "interceptor-wreck",
  vehicle: true,
  parts: [
    // The pallet sprung: its skids apart, a member thrown.
    turned(P(0.02, -0.33, 0.06), 0.46, 0.045, 0.035, "paint-olive", { yaw: 0.14 }, { bevel: 0.012 }),
    turned(P(-0.05, 0.38, 0.05), 0.46, 0.045, 0.035, "paint-olive", { yaw: -0.2, roll: 0.2 }, { bevel: 0.012 }),
    turned(P(0.5, 0.1, 0.03), 0.34, 0.04, 0.03, "gunmetal", { yaw: 1.2 }, { bevel: 0.01 }),
    // The pedestal over on its side, the turntable's plate off it.
    { ...tube(-0.27, 0.27, { mat: "paint-grey", r: 0.23, solid: true, bevel: 0.03, turn: { yaw: 0.7 } }), at: P(0.08, 0.02, 0.22) },
    disc(P(0.52, 0.5, 0.03), { mat: "gunmetal", r: 0.2, h: 0.018, bevel: 0.006, turn: { roll: 0.2 } }),
    // The radome split: its two halves lying open.
    ball(P(-0.5, -0.5, 0.1), { mat: "paint-white", r: 0.21, ry: 0.2, rz: 0.1, turn: { yaw: 0.5, roll: 0.3 } }),
    ball(P(-0.72, -0.16, 0.08), { mat: "paint-white", r: 0.17, ry: 0.19, rz: 0.08, turn: { yaw: -0.8 } }),
    // The gun thrown clear, its barrels splayed.
    turned(P(0.42, -0.5, 0.08), 0.2, 0.085, 0.075, "gunmetal", { yaw: -0.5, roll: 0.5 }, { bevel: 0.014 }),
    rod(P(0.58, -0.6, 0.09), P(1.02, -0.86, 0.04), 0.016, "parkerized"),
    rod(P(0.58, -0.58, 0.1), P(1.06, -0.7, 0.16), 0.016, "parkerized"),
    rod(P(0.58, -0.62, 0.08), P(0.96, -0.98, 0.03), 0.016, "parkerized"),
    // The drum burst, its rounds spilled; the control box on its face.
    { ...tube(-0.3, 0.3, { mat: "paint-olive", r: 0.15, solid: true, bevel: 0.012, turn: { yaw: 2.2 } }), at: P(-0.4, 0.36, 0.14) },
    turned(P(0.2, 0.66, 0.07), 0.12, 0.11, 0.07, "paint-grey", { yaw: 0.9 }, { bevel: 0.014 }),
    spilled(-0.16, 0.66, 0.3),
    spilled(-0.06, 0.74, 1.4),
    spilled(-0.24, 0.8, 2.4),
    spilled(-0.66, 0.56, 0.9),
    spilled(-0.02, 0.56, 2.9),
  ],
};

export const INTERCEPTOR_MODELS: readonly ModelDef[] = [INTERCEPTOR_BASE, INTERCEPTOR_CRADLE, INTERCEPTOR_GUN_MODEL, INTERCEPTOR_WRECK];

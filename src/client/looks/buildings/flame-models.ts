/**
 * The Flame Sentry's models (the model atlas, P7b; life size): a flamethrower on a sled, for a doorway.
 *
 * - **What stands** (`FLAME_BASE`): a steel sled — two skids crossed, a pad at each end —, the pump's drum on it
 *   and the pedestal up to the turntable; behind the pedestal two fuel bottles strapped upright, red with a yellow
 *   band, a brass valve on each and a hose from each up to the head; the control box on the pump with its side's
 *   band and its lamp. Written in the order it goes up.
 * - **What turns** (`FLAME_HEAD`): the plate it turns on, the burner's finned housing, the nozzle flaring to its
 *   scorched mouth with the igniter's tube beside it, the flame guard — two plates swept forward either side of the
 *   nozzle, its side's colour along their tops: an open jaw from the camera's height, where the Sentry Turret's
 *   shield is a chevron —, a pressure gauge and the sensor's pod on the housing.
 * - **Its wreck**: the bottles burst and down, the sled bent, the burner on its side, the guard's plates thrown.
 *
 * Frames: the base's origin on the floor under the pedestal, x along the building's facing, y right, z up (m); the
 * head's on the turntable (FLAME_HEAD_Z up), x along the nozzle — its bore FLAME_BORE over that: the sim's nozzle.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { DRAW_SCALE } from "../../rig/space";
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** The turntable's top (m over the floor), the bore over it, and where the nozzle's mouth is (m ahead of the pivot). */
export const FLAME_HEAD_Z = 0.82;
export const FLAME_BORE = 0.13;
export const FLAME_MUZZLE = 0.64;

/** Where the two bottles stand (the base's frame), their radius and their shoulder's height. */
const BOTTLES: readonly (readonly [number, number])[] = [
  [-0.27, -0.135],
  [-0.27, 0.135],
];
const BOTTLE = { r: 0.105, top: 0.72 } as const;

/** A fuel bottle standing at (x, y): its body and band, its domed shoulder, its collar and valve. */
function bottle(x: number, y: number): PartDef[] {
  return [
    post(x, y, 0.05, BOTTLE.top, BOTTLE.r, "paint-red"),
    post(x, y, 0.4, 0.5, BOTTLE.r + 0.004, "paint-yellow"),
    ball(P(x, y, BOTTLE.top), { mat: "paint-red", r: BOTTLE.r, rz: 0.055 }),
    disc(P(x, y, BOTTLE.top + 0.065), { mat: "gunmetal", r: 0.035, h: 0.02, bevel: 0.005 }),
    disc(P(x, y, BOTTLE.top + 0.095), { mat: "brass", r: 0.022, h: 0.012, bevel: 0.004 }),
  ];
}

export const FLAME_BASE: ModelDef = {
  id: "flame-sentry",
  vehicle: true,
  parts: [
    // The sled: two skids crossed, a pad at each end.
    ...[-1, 1].map((side) => turned(P(0, 0, 0.035), 0.56, 0.045, 0.03, "gunmetal", { yaw: (side * Math.PI) / 4 }, { bevel: 0.012 })),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => disc(P(sx * 0.385, sy * 0.385, 0.014), { mat: "steel", r: 0.06, h: 0.014, bevel: 0.004 }))),
    // The pump's drum and the pedestal.
    disc(P(0.06, 0, 0.19), { mat: "paint-grey", r: 0.17, h: 0.13, bevel: 0.02 }),
    disc(P(0.06, 0, 0.33), { mat: "gunmetal", r: 0.13, h: 0.012, bevel: 0.004 }),
    post(0.06, 0, 0.32, FLAME_HEAD_Z - 0.04, 0.06, "paint-olive"),
    // The two bottles, the strap round them.
    ...BOTTLES.flatMap(([x, y]) => bottle(x, y)),
    box(-0.385, -0.155, { mat: "black", w: 0.255, h: 0.018, z: 0.6, bevel: 0.008 }),
    // A hose from each up to the head.
    ...BOTTLES.map(([x, y]) => rod(P(x, y, BOTTLE.top + 0.1), P(-0.02, y * 0.4, FLAME_HEAD_Z - 0.02), 0.016, "rubber")),
    // The control box on the pump: its side's band, its lamp.
    box(0.1, 0.3, { mat: "paint-grey", w: 0.07, y: 0.2, h: 0.07, z: 0.4, bevel: 0.012 }),
    box(0.098, 0.302, { mat: "livery", w: 0.072, y: 0.2, h: 0.018, z: 0.44, bevel: 0.005 }),
    disc(P(0.24, 0.2, 0.475), { mat: "led-red", r: 0.014, h: 0.006, anim: "light" }),
    // The turntable.
    disc(P(0.06, 0, FLAME_HEAD_Z - 0.014), { mat: "gunmetal", r: 0.125, h: 0.014, bevel: 0.006 }),
  ],
};

/** How far ahead of the base's origin the head's pivot stands (m): the pedestal's. */
export const FLAME_PIVOT_X = 0.06;

/** The head's anchors, in the mounts' units (client/mounts.ts): its nozzle's mouth on the bore. */
const ANCHORS: WeaponGeometry = { butt: -0.24 / DRAW_SCALE.xy, muzzle: FLAME_MUZZLE / DRAW_SCALE.xy, bore: 0, support: null, port: P(0, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 };

export const FLAME_HEAD: ModelDef = {
  id: "flame-head",
  vehicle: true,
  anchors: ANCHORS,
  parts: [
    // The plate it turns on, the cradle.
    disc(P(0, 0, 0.018), { mat: "gunmetal", r: 0.105, h: 0.018, bevel: 0.006 }),
    box(-0.1, 0.12, { mat: "paint-olive", w: 0.075, h: 0.035, z: 0.07, bevel: 0.01 }),
    // The burner's housing, finned; the valve block at its back with the two hoses' unions.
    tube(-0.2, 0.34, { mat: "paint-black", r: 0.066, z: FLAME_BORE, solid: true, bevel: 0.008, detail: "ribs", n: 7 }),
    box(-0.27, -0.2, { mat: "gunmetal", w: 0.07, h: 0.05, z: FLAME_BORE, bevel: 0.01 }),
    ...[-1, 1].map((side) => ball(P(-0.26, side * 0.05, FLAME_BORE + 0.02), { mat: "brass", r: 0.022 })),
    // The nozzle, flaring to its scorched mouth; the igniter's tube beside it.
    tube(0.34, 0.56, { mat: "steel", r: 0.034, r1: 0.046, z: FLAME_BORE, solid: true, bevel: 0.004 }),
    tube(0.55, FLAME_MUZZLE - 0.008, { mat: "black", r: 0.05, r1: 0.056, z: FLAME_BORE, solid: true, bevel: 0.004, detail: "slots", n: 6 }),
    tube(FLAME_MUZZLE - 0.01, FLAME_MUZZLE, { mat: "black", r: 0.055, z: FLAME_BORE, solid: true, detail: "bore", param: 0.036 }),
    tube(0.3, 0.6, { mat: "brass", r: 0.012, y: 0.07, z: FLAME_BORE - 0.02, solid: true }),
    // The flame guard: two plates swept forward either side of the nozzle, its side's colour along their tops.
    ...[-1, 1].flatMap((side) => [
      turned(P(0.4, side * 0.2, FLAME_BORE), 0.014, 0.15, 0.13, "paint-olive", { yaw: side * -0.5 }, { bevel: 0.012 }),
      turned(P(0.4, side * 0.2, FLAME_BORE + 0.138), 0.019, 0.15, 0.009, "livery", { yaw: side * -0.5 }, { bevel: 0.006 }),
    ]),
    // On the housing: the pressure gauge and its needle, the sensor's pod and its lens, the status lamp.
    disc(P(-0.11, -0.03, FLAME_BORE + 0.07), { mat: "brass", r: 0.03, h: 0.008, bevel: 0.004 }),
    disc(P(-0.11, -0.03, FLAME_BORE + 0.08), { mat: "paint-cream", r: 0.023, h: 0.003 }),
    turned(P(-0.106, -0.025, FLAME_BORE + 0.085), 0.014, 0.003, 0.002, "paint-red", { yaw: 0.9 }, { bevel: 0.001 }),
    box(0.05, 0.22, { mat: "paint-black", w: 0.036, h: 0.026, z: FLAME_BORE + 0.09, bevel: 0.008 }),
    tube(0.215, 0.24, { mat: "glass", r: 0.024, z: FLAME_BORE + 0.09, solid: true, bevel: 0.004 }),
    disc(P(-0.02, 0.04, FLAME_BORE + 0.072), { mat: "paint-black", r: 0.018, h: 0.008, bevel: 0.004 }),
  ],
};

export const FLAME_WRECK: ModelDef = {
  id: "flame-sentry-wreck",
  vehicle: true,
  parts: [
    // The sled bent, its skids sprung apart.
    turned(P(0.05, -0.04, 0.035), 0.56, 0.045, 0.03, "gunmetal", { yaw: 0.62 }, { bevel: 0.012 }),
    turned(P(-0.06, 0.08, 0.04), 0.5, 0.045, 0.03, "gunmetal", { yaw: -0.98, roll: 0.12 }, { bevel: 0.012 }),
    // The pump's drum split, the pedestal down.
    disc(P(0.1, 0.06, 0.1), { mat: "paint-grey", r: 0.17, h: 0.08, bevel: 0.02, turn: { roll: 0.28 } }),
    rod(P(0.16, 0.14, 0.07), P(0.5, 0.46, 0.06), 0.06, "paint-olive"),
    // The bottles burst: one down and split open, one thrown clear.
    rod(P(-0.56, -0.3, 0.1), P(-0.06, -0.52, 0.1), BOTTLE.r, "paint-red"),
    ball(P(-0.03, -0.535, 0.1), { mat: "paint-red", r: 0.06, ry: BOTTLE.r, rz: BOTTLE.r, turn: { yaw: -0.42 } }),
    rod(P(-0.62, 0.34, 0.09), P(-0.3, 0.62, 0.09), BOTTLE.r * 0.95, "paint-red"),
    turned(P(-0.36, 0.05, 0.02), 0.2, 0.13, 0.012, "paint-red", { yaw: 0.8 }, { bevel: 0.01 }),
    // The burner on its side, its nozzle bent; the guard's plates thrown.
    rod(P(0.34, -0.22, 0.07), P(0.76, -0.4, 0.07), 0.066, "paint-black"),
    rod(P(0.74, -0.4, 0.07), P(0.9, -0.34, 0.16), 0.04, "steel"),
    turned(P(0.56, 0.2, 0.016), 0.15, 0.13, 0.012, "paint-olive", { yaw: 0.4 }, { bevel: 0.008 }),
    turned(P(0.14, -0.62, 0.04), 0.15, 0.13, 0.012, "paint-olive", { yaw: -1.2, roll: 0.25 }, { bevel: 0.008 }),
    // The control box, a hose, the strap.
    turned(P(0.34, 0.5, 0.07), 0.1, 0.07, 0.07, "paint-grey", { yaw: 1.0, roll: 1.3 }, { bevel: 0.012 }),
    rod(P(-0.2, -0.1, 0.03), P(0.12, -0.3, 0.03), 0.016, "rubber"),
    turned(P(-0.5, 0.02, 0.012), 0.2, 0.02, 0.008, "black", { yaw: 1.3 }, { bevel: 0.004 }),
  ],
};

export const FLAME_MODELS: readonly ModelDef[] = [FLAME_BASE, FLAME_HEAD, FLAME_WRECK];

/**
 * The M134 minigun's models (heavy-models.ts joins them): the gun, carried at
 * the hip, and the ammo pack its gunner wears while carrying it (drawn on the
 * soldier's back by the soldier shader, the feed chute run from the pack's
 * outlet to the gun's feed: `ModelDef.hose`).
 *
 * The gun, in the weapon frame (the firing hand on the pistol grip under the
 * housing's rear, x along the barrels, y right, z up), the barrels' axis 7.5 cm
 * over the grip: six barrels round the axis (anim "spin": they turn with the
 * spin and glow with the heat), clamped at the middle and the muzzle (the
 * clamps turn with them), the rotor housing, the drive motor with its cooling
 * fins along the top right, the delinker low on the right with the chute's
 * coupling at its back (the chute runs forward from the pack along the
 * gunner's right side, where it shows), the brass chute under the housing
 * (where the empties and links pour out), the carrying handle over the housing
 * where the off hand holds it, the pistol grip with its guard, and the rear
 * plate.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, cluster, disc, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { carryHandle, heldMag, ON_SIDE, pistolGrip, strut, trigger, W } from "./heavy-kit";

/** The barrels' axis over the grip (m). */
const AXIS = 0.075;

const M134_ANCHORS: WeaponGeometry = {
  butt: -0.175,
  muzzle: 0.8,
  bore: AXIS,
  support: W(0.15, 0, 0.19),
  port: W(0.07, -0.02, 0.01),
  magWell: W(-0.04, 0.09, 0.035),
  handle: W(-0.04, 0.09, 0.035),
  travel: 0.04,
  kick: 0.004,
};

/**
 * The M134: six barrels (anim "spin"), three clamps, the rotor housing, the motor, the delinker and its coupling,
 * the brass chute, the carrying handle, the grip, the rear plate.
 */
const M134: ModelDef = {
  id: "m134",
  anchors: M134_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.06, [0.12, 0.14, 0.1]),
  // The feed chute from the pack meets the gun at the delinker's coupling, low on its right, at the back.
  hose: P(-0.078, 0.108, 0.03),
  parts: [
    // The rear plate and its bolts, the housing's rear cap.
    box(-0.178, -0.158, { mat: "black", w: 0.058, h: 0.052, z: AXIS, bevel: 0.006 }),
    tube(-0.16, -0.13, { mat: "gunmetal", r: 0.05, z: AXIS, solid: true, bevel: 0.004 }),
    // The rotor housing: a steel drum, a band round its middle, its front ring where the barrels enter.
    tube(-0.135, 0.2, { mat: "gunmetal", r: 0.058, z: AXIS, solid: true, bevel: 0.004 }),
    tube(0.02, 0.045, { mat: "black", r: 0.0605, z: AXIS, solid: true, bevel: 0.002 }),
    tube(0.19, 0.23, { mat: "black", r: 0.056, z: AXIS, solid: true, bevel: 0.004, detail: "holes", n: 6, anim: "spin" }),
    // The barrels, turning; the middle clamp and the muzzle clamp turn with them.
    cluster(0.22, 0.8, { mat: "gunmetal", count: 6, r: 0.0105, radius: 0.0285, z: AXIS, solid: true, anim: "spin" }),
    tube(0.49, 0.515, { mat: "black", r: 0.046, z: AXIS, solid: true, bevel: 0.003, detail: "holes", n: 6, anim: "spin" }),
    tube(0.745, 0.772, { mat: "black", r: 0.046, z: AXIS, solid: true, bevel: 0.003, detail: "holes", n: 6, anim: "spin" }),
    // The drive motor along the top right: its finned body and its end cap, the cable's plug.
    tube(-0.11, 0.1, { mat: "paint-olive", r: 0.029, y: 0.046, z: AXIS + 0.058, solid: true, bevel: 0.004, detail: "ribs", n: 9 }),
    tube(0.1, 0.13, { mat: "black", r: 0.022, r1: 0.014, y: 0.046, z: AXIS + 0.058, solid: true, bevel: 0.003 }),
    box(-0.13, -0.1, { mat: "black", w: 0.012, h: 0.012, y: 0.046, z: AXIS + 0.058, bevel: 0.003 }),
    // The delinker low on the right, the belt's brass in its throat, and the chute's coupling at its back.
    box(-0.06, 0.135, { mat: "black", w: 0.026, h: 0.03, y: 0.07, z: 0.034, bevel: 0.005 }),
    box(0.0, 0.12, { mat: "brass", w: 0.009, h: 0.005, y: 0.07, z: 0.066, bevel: 0.003, detail: "ribs", n: 12, anim: "mag" }),
    tube(-0.092, -0.04, { mat: "gunmetal", r: 0.024, y: 0.1, z: 0.03, solid: true, bevel: 0.003, turn: { yaw: -0.5 }, detail: "ribs", n: 3 }),
    // The brass chute under the housing: the empties and links pour out of it.
    box(0.04, 0.11, { mat: "black", w: 0.022, h: 0.028, y: -0.02, z: 0.012, bevel: 0.004, turn: { roll: 0.3 } }),
    // The carrying handle over the housing (the off hand's), on two posts.
    ...carryHandle(0.06, 0.24, { base: AXIS + 0.05, top: 0.19, w: 0.0085 }),
    // The pistol grip under the housing's rear, its guard and the trigger.
    ...pistolGrip(-0.004, { top: 0.026, len: 0.105, rake: 0.26, w: 0.0155, depth: 0.019, mat: "rubber", stipple: true }),
    strut([-0.022, 0, -0.07], [0.07, 0, 0.022], 0.006, "black"),
    trigger(0.03, 0.006),
    // The switch box on the housing's left rear (the motor's power, from the pack).
    box(-0.13, -0.075, { mat: "black", w: 0.016, h: 0.022, y: -0.056, z: AXIS + 0.036, bevel: 0.004 }),
    disc(P(-0.1, -0.056, AXIS + 0.06), { mat: "glow-red", r: 0.004, h: 0.002 }),
  ],
};

/**
 * The ammo pack a minigunner wears (the soldier shader draws it on the back while the gun is carried): an olive
 * steel case of belted rounds on a frame, its lid and latches, a carrying strap, the stencilled band, the battery
 * on its left side, and the chute's outlet elbow at its bottom right (`hose`). Its frame: x toward the wearer's
 * front, y to the wearer's right, z up, the case's middle at the origin.
 */
const M134_PACK: ModelDef = {
  id: "m134-pack",
  hose: P(0.04, 0.215, -0.12),
  parts: [
    // The frame against the back, and the case on it.
    box(0.052, 0.07, { mat: "black", w: 0.15, h: 0.17, z: -0.01, bevel: 0.004 }),
    box(-0.1, 0.058, { mat: "paint-olive", w: 0.172, h: 0.158, z: 0.0, bevel: 0.012 }),
    // The lid: a lip round the top, two latches on its back edge, the strap handle across it.
    box(-0.103, 0.061, { mat: "paint-olive", w: 0.176, h: 0.014, z: 0.146, bevel: 0.006 }),
    box(-0.109, -0.097, { mat: "steel", w: 0.012, h: 0.018, y: -0.1, z: 0.13, bevel: 0.002 }),
    box(-0.109, -0.097, { mat: "steel", w: 0.012, h: 0.018, y: 0.1, z: 0.13, bevel: 0.002 }),
    box(-0.05, 0.0, { mat: "leather", w: 0.1, h: 0.006, z: 0.166, bevel: 0.004 }),
    // Ribs down the back face and the stencilled band across it.
    box(-0.105, -0.097, { mat: "paint-olive", w: 0.009, h: 0.14, y: -0.07, z: -0.005, bevel: 0.003 }),
    box(-0.105, -0.097, { mat: "paint-olive", w: 0.009, h: 0.14, y: 0.07, z: -0.005, bevel: 0.003 }),
    box(-0.1035, -0.099, { mat: "paint-yellow", w: 0.05, h: 0.006, z: 0.06, bevel: 0.001 }),
    // The battery on its left side, and its cable's plug.
    box(-0.07, 0.045, { mat: "black", w: 0.028, h: 0.07, y: -0.2, z: -0.06, bevel: 0.006 }),
    box(-0.03, 0.0, { mat: "glow-green", w: 0.004, h: 0.004, y: -0.229, z: -0.02, bevel: 0.001 }),
    // The outlet at its bottom right: a flange and the elbow the chute leaves by, forward along the wearer's side.
    box(-0.04, 0.03, { mat: "black", w: 0.03, h: 0.03, y: 0.18, z: -0.11, bevel: 0.006 }),
    tube(0.0, 0.055, { mat: "gunmetal", r: 0.022, y: 0.21, z: -0.12, solid: true, bevel: 0.003, detail: "ribs", n: 3 }),
  ],
};

export const M134_MODELS: readonly ModelDef[] = [M134, M134_PACK];

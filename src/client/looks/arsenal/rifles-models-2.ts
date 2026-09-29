/**
 * The rifles' models, part two (rifles-models.ts joins them): the FAMAS, the
 * SG 553, the AUG and the FN F2000. Three are bullpups: their magazine well
 * sits behind the firing hand's grip (negative x) and the butt right behind
 * it, so the gun is short for its barrel; the rig's hands follow the anchors
 * (the support hand on the handguard or the AUG's foregrip, the off hand back
 * to the well in a reload), with no hold of their own.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { barrel, magazine, muzzle, rail, scope } from "../model-kit";
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { heldMag, ON_SIDE, pistolGrip, scopeRing, strut, trigger, W } from "./rifles-kit";

// ------------------------------------------------------------------- FAMAS

const FAMAS_ANCHORS: WeaponGeometry = {
  butt: -0.305,
  muzzle: 0.47,
  bore: 0.05,
  support: W(0.2, -0.004, 0.022),
  port: W(-0.06, 0.028, 0.058),
  magWell: W(-0.125, 0, -0.008),
  handle: W(0.0, 0, 0.082),
  travel: 0.06,
  kick: 0.055,
};

/**
 * The FAMAS ("le Clairon"): a black bullpup slab, the long carrying handle
 * over it on two posts with the sights at its ends, the magazine behind the
 * grip, the full-hand trigger guard, a grey ribbed handguard, the bipod's legs
 * folded along it (two lines either side of the barrel from above) and the
 * muzzle's grenade ring.
 */
const FAMAS: ModelDef = {
  id: "famas",
  anchors: FAMAS_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.06, [0.035, 0.037, 0.04]),
  parts: [
    // The stock: its top level, its underside rising from the tall butt to the magazine well; the cheek rest on top.
    box(-0.3, -0.036, { mat: "polymer", w: 0.0215, w1: 0.02, h: 0.05, h1: 0.034, z: 0.034, bevel: 0.011, turn: { pitch: 0.06 } }),
    box(-0.309, -0.297, { mat: "rubber", w: 0.022, h: 0.05, z: 0.026, bevel: 0.003 }),
    box(-0.272, -0.118, { mat: "polymer", w: 0.0158, w1: 0.0145, h: 0.0065, z: 0.081, bevel: 0.0055 }),
    box(-0.045, 0.132, { mat: "polymer", w: 0.019, h: 0.024, z: 0.047, bevel: 0.007 }),
    box(-0.1, -0.02, { mat: "black", w: 0.0008, h: 0.0085, y: 0.0203, z: 0.058, bevel: 0.001 }),
    // The carrying handle: a bar on two posts, the rear sight on its back end and the front sight on its nose.
    box(-0.205, 0.152, { mat: "black", w: 0.0075, h: 0.0062, z: 0.118, bevel: 0.004 }),
    box(-0.205, -0.172, { mat: "black", w: 0.0085, h: 0.021, z: 0.1, bevel: 0.004 }),
    box(0.112, 0.152, { mat: "black", w: 0.0085, w1: 0.0075, h: 0.025, z: 0.096, bevel: 0.004 }),
    box(-0.198, -0.178, { mat: "black", w: 0.0092, h: 0.0055, z: 0.128, bevel: 0.0015 }),
    box(0.132, 0.149, { mat: "black", w: 0.0055, h: 0.0075, z: 0.128, bevel: 0.0015 }),
    box(-0.022, 0.02, { mat: "gunmetal", w: 0.004, h: 0.004, z: 0.077, bevel: 0.0015, anim: "action", travel: 0.06 }),
    ...pistolGrip(0.0, { top: 0.024, len: 0.095, rake: 0.22, w: 0.0125, depth: 0.017, mat: "polymer", stipple: true }),
    trigger(0.024, 0.012),
    // The full-hand trigger guard, from the grip's foot up to the body.
    strut([-0.016, 0, -0.066], [0.105, 0, 0.02], 0.0062, "polymer"),
    ...magazine(-0.125, { top: 0.006, len: 0.13, depth: 0.046, w: 0.0115, curve: 0.06, mat: "black" }),
    box(0.132, 0.31, { mat: "grey", w: 0.018, w1: 0.0165, h: 0.0185, h1: 0.0165, z: 0.043, bevel: 0.007, detail: "ribs", n: 6 }),
    // The bipod folded: a leg along each side of the handguard, the hinge at its front.
    strut([0.14, 0.022, 0.032], [0.36, 0.022, 0.034], 0.0034, "gunmetal"),
    strut([0.14, -0.022, 0.032], [0.36, -0.022, 0.034], 0.0034, "gunmetal"),
    box(0.33, 0.352, { mat: "black", w: 0.0245, h: 0.0065, z: 0.036, bevel: 0.002 }),
    ...barrel(0.31, 0.44, { r: 0.0088, z: 0.05 }),
    tube(0.408, 0.422, { mat: "black", r: 0.0132, z: 0.05, solid: true, bevel: 0.002 }),
    ...muzzle("hider", 0.438, 0.47, { r: 0.0118, z: 0.05 }),
  ],
};

// ------------------------------------------------------------------ SG 553

const SG_ANCHORS: WeaponGeometry = {
  butt: -0.33,
  muzzle: 0.5,
  bore: 0.05,
  support: W(0.255, -0.004, 0.014),
  port: W(0.08, 0.03, 0.058),
  magWell: W(0.09, 0, -0.012),
  handle: W(0.1, 0.034, 0.055),
  travel: 0.07,
  kick: 0.06,
};

/**
 * The SG 553: a SIG 550-series rifle — a skeletal folding stock, the black
 * receiver with its cocking knob on the right, the ribbed polymer handguard,
 * the translucent amber magazine SIG is known for, a scope on a high mount
 * and a birdcage.
 */
const SG553: ModelDef = {
  id: "sg553",
  anchors: SG_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.07, [0.4, 0.19, 0.045]),
  parts: [
    strut([-0.322, 0, 0.061], [-0.09, 0, 0.062], 0.0058, "black"),
    strut([-0.322, 0, -0.004], [-0.09, 0, 0.026], 0.0058, "black"),
    box(-0.333, -0.316, { mat: "rubber", w: 0.019, h: 0.042, z: 0.029, bevel: 0.004 }),
    box(-0.094, -0.07, { mat: "black", w: 0.0145, h: 0.022, z: 0.044, bevel: 0.003 }),
    box(-0.072, 0.166, { mat: "black", w: 0.0145, h: 0.026, z: 0.041, bevel: 0.004 }),
    box(-0.062, 0.152, { mat: "black", w: 0.011, h: 0.004, z: 0.071, bevel: 0.0015 }),
    box(0.035, 0.118, { mat: "gunmetal", w: 0.0006, h: 0.0042, y: 0.0148, z: 0.058, anim: "action", travel: 0.07 }),
    // The cocking knob: a stem out of the right side and its ball.
    tube(0.094, 0.114, { mat: "black", r: 0.0034, y: 0.0235, z: 0.055, solid: true, turn: { yaw: Math.PI / 2 }, anim: "action", travel: 0.07 }),
    { ...ball(P(0.104, 0.035, 0.055), { mat: "black", r: 0.0068 }), anim: "action", travel: 0.07 },
    ...pistolGrip(-0.002, { top: 0.015, len: 0.098, rake: 0.3, w: 0.0125, depth: 0.017, mat: "polymer", stipple: true }),
    box(0.004, 0.07, { mat: "black", w: 0.004, h: 0.002, z: -0.006 }),
    trigger(0.03, 0.007),
    ...magazine(0.092, { top: 0.014, len: 0.172, depth: 0.05, w: 0.013, curve: 0.28, mat: "amber" }),
    box(0.166, 0.352, { mat: "polymer", w: 0.021, w1: 0.019, h: 0.022, h1: 0.0195, z: 0.044, bevel: 0.008, detail: "ribs", n: 7 }),
    // The front sight post between its ears, over the gas block.
    box(0.352, 0.376, { mat: "black", w: 0.0095, h: 0.026, z: 0.064, bevel: 0.003 }),
    box(0.357, 0.371, { mat: "black", w: 0.0105, h: 0.004, z: 0.092, bevel: 0.0015 }),
    ...barrel(0.35, 0.462, { r: 0.0088, z: 0.05 }),
    ...muzzle("hider", 0.46, 0.5, { r: 0.0115, z: 0.05 }),
    // The scope on its high mount.
    scopeRing(-0.014, { base: 0.074, top: 0.104, w: 0.0095 }),
    scopeRing(0.062, { base: 0.074, top: 0.104, w: 0.0095 }),
    ...scope(-0.078, 0.138, { z: 0.113, r: 0.0155, eye: 0.0205, obj: 0.0255 }),
  ],
};

// --------------------------------------------------------------------- AUG

const AUG_ANCHORS: WeaponGeometry = {
  butt: -0.318,
  muzzle: 0.46,
  bore: 0.05,
  support: W(0.178, 0, -0.04),
  port: W(-0.08, 0.03, 0.055),
  magWell: W(-0.125, 0, -0.01),
  handle: W(0.015, -0.03, 0.064),
  travel: 0.07,
  kick: 0.05,
};

/**
 * The Steyr AUG: an olive-drab bullpup shell with the big trigger guard that
 * closes under both hands, the smoke-translucent magazine behind the grip,
 * the scope on its carry-handle mount over the black receiver, the barrel out
 * in front with its gas cylinder and folding vertical foregrip, a three-prong
 * flash hider.
 */
const AUG: ModelDef = {
  id: "aug",
  anchors: AUG_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.065, [0.055, 0.06, 0.066]),
  parts: [
    // The shell: the stock's body rounded off at the butt, rising a little to the receiver, then the front over the guard.
    box(-0.308, -0.02, { mat: "od-green", w: 0.025, w1: 0.0235, h: 0.043, h1: 0.034, z: 0.031, bevel: 0.02, turn: { pitch: 0.025 } }),
    box(-0.05, 0.118, { mat: "od-green", w: 0.0235, w1: 0.0205, h: 0.029, h1: 0.024, z: 0.04, bevel: 0.014 }),
    box(-0.316, -0.304, { mat: "rubber", w: 0.022, h: 0.038, z: 0.028, bevel: 0.005 }),
    box(-0.14, 0.074, { mat: "black", w: 0.0162, h: 0.0145, z: 0.07, bevel: 0.005 }),
    box(-0.12, -0.04, { mat: "od-green", w: 0.0008, h: 0.01, y: 0.0245, z: 0.046, bevel: 0.001 }),
    box(0.0, 0.03, { mat: "black", w: 0.004, h: 0.005, y: -0.019, z: 0.066, bevel: 0.0015, anim: "action", travel: 0.07 }),
    // The scope on its carry-handle mount.
    box(-0.1, 0.064, { mat: "black", w: 0.011, h: 0.0105, z: 0.091, bevel: 0.003 }),
    ...scope(-0.122, 0.09, { z: 0.113, r: 0.0165, eye: 0.0205, obj: 0.0245 }),
    // The grip, and the trigger guard closing under both hands: its foot and its front, sweeping up to the body.
    ...pistolGrip(0.0, { top: 0.02, len: 0.09, rake: 0.15, w: 0.013, depth: 0.018, mat: "od-green" }),
    box(-0.022, 0.108, { mat: "od-green", w: 0.012, h: 0.0078, z: -0.066, bevel: 0.006 }),
    strut([0.102, 0, -0.066], [0.114, 0, 0.012], 0.0105, "od-green"),
    trigger(0.022, 0.004),
    ...magazine(-0.125, { top: 0.002, len: 0.15, depth: 0.046, w: 0.012, curve: 0.16, mat: "smoke" }),
    // The barrel out in front, its gas cylinder over it, the foregrip's clamp and the foregrip under it.
    tube(0.1, 0.422, { mat: "gunmetal", r: 0.0105, r1: 0.009, z: 0.05, solid: true, bevel: 0.002 }),
    tube(0.118, 0.215, { mat: "gunmetal", r: 0.0068, z: 0.066, solid: true, bevel: 0.002 }),
    tube(0.158, 0.198, { mat: "black", r: 0.0158, z: 0.05, solid: true, bevel: 0.003 }),
    ...pistolGrip(0.178, { top: 0.034, len: 0.078, rake: -0.12, w: 0.0115, depth: 0.014, mat: "black" }),
    ...muzzle("hider", 0.42, 0.46, { r: 0.0118, z: 0.05 }),
  ],
};

// ------------------------------------------------------------------- F2000

const F2000_ANCHORS: WeaponGeometry = {
  butt: -0.294,
  muzzle: 0.4,
  bore: 0.05,
  support: W(0.165, -0.004, 0.004),
  port: W(0.19, 0.032, 0.064),
  magWell: W(-0.12, 0, -0.01),
  handle: W(0.115, -0.03, 0.058),
  travel: 0.06,
  kick: 0.045,
};

/**
 * The FN F2000: a smooth sand shell sculpted round everything — a rear body
 * with a black band down its flanks, a rounded nose over the barrel, the
 * integral optic's rounded housing on top, the big trigger guard sweeping
 * forward into the fore-end, the magazine behind the grip, and the ejection
 * chute along the right that throws its brass forward, by the muzzle.
 */
const F2000: ModelDef = {
  id: "f2000",
  anchors: F2000_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.06, [0.035, 0.037, 0.04]),
  parts: [
    box(-0.286, 0.0, { mat: "sand", w: 0.026, w1: 0.025, h: 0.046, h1: 0.04, z: 0.034, bevel: 0.018 }),
    box(-0.294, -0.284, { mat: "rubber", w: 0.024, h: 0.044, z: 0.034, bevel: 0.004 }),
    box(-0.232, -0.01, { mat: "polymer", w: 0.0264, h: 0.0105, z: 0.026, bevel: 0.004 }),
    // The nose: the body carried forward over the barrel, then rounded off round it.
    box(-0.012, 0.16, { mat: "sand", w: 0.0242, w1: 0.021, h: 0.031, h1: 0.026, z: 0.052, bevel: 0.015 }),
    ball(P(0.178, 0, 0.051), { mat: "sand", r: 0.07, ry: 0.0205, rz: 0.025 }),
    // The optic's housing, its lens glinting in front, a short rail on it.
    box(-0.08, 0.09, { mat: "black", w: 0.0175, h: 0.0165, z: 0.099, bevel: 0.013 }),
    { ...disc(P(0.088, 0, 0.101), { mat: "glass", r: 0.0115, h: 0.001 }), turn: { yaw: 0, pitch: -1.2, roll: 0 } },
    ...rail(-0.055, 0.07, { top: 0.118, w: 0.0085 }),
    // The grip in the trigger guard, which sweeps forward and up into the fore-end.
    ...pistolGrip(0.0, { top: 0.018, len: 0.086, rake: 0.25, w: 0.0135, depth: 0.018, mat: "sand" }),
    box(-0.02, 0.122, { mat: "sand", w: 0.0125, h: 0.0088, z: -0.066, bevel: 0.007 }),
    strut([0.112, 0, -0.064], [0.165, 0, 0.024], 0.0128, "sand"),
    trigger(0.022, 0.003),
    ...magazine(-0.122, { top: 0.002, len: 0.138, depth: 0.046, w: 0.0125, curve: 0.1, mat: "black" }),
    // The forward ejection chute along the right, and the charging handle up front on the left.
    tube(0.03, 0.2, { mat: "black", r: 0.0055, y: 0.0245, z: 0.066, solid: true, bevel: 0.0015 }),
    box(0.1, 0.13, { mat: "black", w: 0.004, h: 0.005, y: -0.0215, z: 0.062, bevel: 0.0015, anim: "action", travel: 0.06 }),
    ...barrel(0.22, 0.37, { r: 0.0092, z: 0.05 }),
    ...muzzle("hider", 0.366, 0.4, { r: 0.0118, z: 0.05 }),
  ],
};

export const RIFLES_MODELS_2: readonly ModelDef[] = [FAMAS, SG553, AUG, F2000];

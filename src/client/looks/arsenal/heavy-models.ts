/**
 * The Phase 3 arsenal's models (the model atlas, P7b): Heavy: M249, Negev (primaries, as in CS), M134 minigun (heavy category).
 * Built from the part kit (model-kit.ts, model-parts.ts); their looks are
 * heavy.ts. APPEND ONLY.
 *
 * In the weapon frame (the firing hand's grip at the origin, x along the
 * barrel, y right, z up; the bore 5 cm over the grip), at life size, solid, so
 * each reads from above in the hands and from its side lying on the floor.
 * This file: the two machine guns — a wide receiver with the feed cover on top
 * (it rises in a reload: anim "lid"), the belt's brass running in from the box
 * on the left (from above, the box sticking out left of the gun says "machine
 * gun"), a barrel that glows after a long burst, a bipod folded under it;
 * heavy-models-m134.ts: the minigun and the ammo pack its gunner wears.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { muzzle } from "../model-kit";
import { box, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { beltBox, beltIn, bipodFolded, carryHandle, feedCover, heldMag, hotBarrel, ON_SIDE, pistolGrip, strut, trigger, W } from "./heavy-kit";
import { M134_MODELS } from "./heavy-models-m134";

// ------------------------------------------------------------------- M249

const M249_ANCHORS: WeaponGeometry = {
  butt: -0.4,
  muzzle: 0.64,
  bore: 0.05,
  support: W(0.235, -0.004, 0.006),
  port: W(0.06, 0.032, 0.03),
  magWell: W(0.085, -0.035, 0.0),
  handle: W(0.0, 0, 0.098),
  travel: 0.08,
  kick: 0.05,
};

/**
 * The M249: a black steel receiver, wide and flat-topped, the feed cover over it with its rail, the olive soft
 * pouch of a hundred rounds hanging off its left side and its belt running in over the edge, the polymer stock and
 * handguard, the perforated heat shield over the barrel, the folding carry handle, the gas tube, the bipod folded
 * under the barrel's front, the front sight post and a slotted flash hider.
 */
const M249: ModelDef = {
  id: "m249",
  anchors: M249_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.07, [0.15, 0.18, 0.09]),
  parts: [
    // The stock: a polymer butt dropping from the buffer tube, its toe line rising to the grip; the rubber pad.
    box(-0.392, -0.128, { mat: "polymer", w: 0.021, w1: 0.019, h: 0.05, h1: 0.026, z: 0.033, bevel: 0.009, turn: { pitch: 0.075 } }),
    box(-0.402, -0.39, { mat: "rubber", w: 0.022, h: 0.052, z: 0.014, bevel: 0.003 }),
    box(-0.36, -0.2, { mat: "polymer", w: 0.012, h: 0.006, z: 0.078, bevel: 0.004 }),
    // The receiver: wide and tall, its rear sight block behind the cover, the charging handle's slot on the right.
    box(-0.135, 0.172, { mat: "black", w: 0.0235, h: 0.033, z: 0.041, bevel: 0.0045 }),
    box(-0.095, -0.05, { mat: "black", w: 0.0125, h: 0.012, z: 0.084, bevel: 0.003 }),
    box(0.03, 0.125, { mat: "gunmetal", w: 0.0006, h: 0.004, y: 0.0238, z: 0.058, bevel: 0.0008 }),
    tube(0.1, 0.122, { mat: "black", r: 0.005, y: 0.03, z: 0.058, solid: true, bevel: 0.0015, turn: { yaw: Math.PI / 2 } }),
    ...feedCover(-0.045, 0.158, { w: 0.0245, h: 0.0085, z: 0.0825, rail0: -0.03 }),
    // The belt: its brass running up out of the pouch, over the receiver's left edge, into the tray under the cover.
    beltIn(0.035, 0.14, { y: -0.028, z: 0.064 }),
    ...pistolGrip(-0.004, { top: 0.009, len: 0.1, rake: 0.3, w: 0.0135, depth: 0.018, mat: "polymer", stipple: true }),
    box(0.002, 0.07, { mat: "black", w: 0.0045, h: 0.0022, z: -0.012 }),
    trigger(0.03, -0.001),
    // The hundred-round soft pouch: olive canvas off the left side, a webbing strap round it.
    ...beltBox(0.028, 0.142, { y: -0.036, z: -0.042, w: 0.034, h: 0.056, mat: "olive", band: "od-green", round: 0.014 }),
    // The handguard under the barrel's root, ribbed.
    box(0.172, 0.29, { mat: "polymer", w: 0.0215, w1: 0.019, h: 0.019, z: 0.022, bevel: 0.007, detail: "ribs", n: 5 }),
    // The barrel, its perforated heat shield over the rear half, the gas tube under it and the gas block.
    hotBarrel(0.16, 0.605, { r: 0.0108, r1: 0.0094, z: 0.05 }),
    tube(0.174, 0.36, { mat: "black", r: 0.0172, z: 0.057, solid: true, bevel: 0.002, detail: "holes", n: 10 }),
    tube(0.29, 0.46, { mat: "gunmetal", r: 0.0068, z: 0.028, solid: true, bevel: 0.0015 }),
    box(0.44, 0.476, { mat: "black", w: 0.0145, h: 0.018, z: 0.036, bevel: 0.003 }),
    // The carrying handle folded up over the barrel.
    ...carryHandle(0.3, 0.41, { base: 0.058, top: 0.098 }),
    // The bipod folded forward under the barrel's front.
    ...bipodFolded(0.46, 0.6, { z: 0.024, half: 0.017 }),
    // The front sight post on its base, and the slotted flash hider.
    box(0.55, 0.572, { mat: "black", w: 0.0065, h: 0.017, z: 0.068, bevel: 0.002 }),
    ...muzzle("hider", 0.603, 0.64, { r: 0.0125, z: 0.05 }),
  ],
};

// ------------------------------------------------------------------- Negev

const NEGEV_ANCHORS: WeaponGeometry = {
  butt: -0.37,
  muzzle: 0.72,
  bore: 0.05,
  support: W(0.265, -0.004, 0.004),
  port: W(0.07, 0.034, 0.028),
  magWell: W(0.1, -0.04, -0.01),
  handle: W(0.005, 0, 0.102),
  travel: 0.08,
  kick: 0.058,
};

/**
 * The Negev: a longer, heavier gun — a skeletal folding stock of tubes, the long black receiver and its railed
 * cover, a big black belt box on its left side with a grey lid and a steel latch, a slotted polymer handguard, the
 * long barrel with its big carrying handle, the bipod folded along the handguard, the hooded front sight and a
 * long slotted flash hider.
 */
const NEGEV: ModelDef = {
  id: "negev",
  anchors: NEGEV_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.09, [0.33, 0.29, 0.205]),
  parts: [
    // The skeletal stock: a top tube, a bottom tube rising to the grip, the butt plate and the cheek piece.
    strut([-0.36, 0, 0.066], [-0.13, 0, 0.066], 0.0065, "black"),
    strut([-0.36, 0, -0.018], [-0.13, 0, 0.026], 0.0065, "black"),
    box(-0.374, -0.356, { mat: "rubber", w: 0.02, h: 0.052, z: 0.024, bevel: 0.004 }),
    box(-0.3, -0.17, { mat: "polymer", w: 0.0125, h: 0.009, z: 0.076, bevel: 0.005 }),
    // The receiver: long and tall; the cocking handle on the left.
    box(-0.14, 0.195, { mat: "black", w: 0.025, h: 0.035, z: 0.041, bevel: 0.0045 }),
    box(-0.06, -0.01, { mat: "gunmetal", w: 0.0055, h: 0.0065, y: -0.029, z: 0.058, bevel: 0.002 }),
    ...feedCover(-0.05, 0.172, { w: 0.026, h: 0.009, z: 0.085, rail0: -0.045, railW: 0.011 }),
    beltIn(0.042, 0.16, { y: -0.03, z: 0.066, w: 0.0115 }),
    ...pistolGrip(-0.004, { top: 0.008, len: 0.102, rake: 0.28, w: 0.014, depth: 0.018, mat: "polymer", stipple: true }),
    box(0.002, 0.072, { mat: "black", w: 0.0045, h: 0.0022, z: -0.013 }),
    trigger(0.03, -0.002),
    // The 150-round belt box: a rigid flat-dark-earth case off the left side, its lid's seam and a latch.
    ...beltBox(0.028, 0.176, { y: -0.042, z: -0.056, w: 0.04, h: 0.066, mat: "polymer", band: "grey", round: 0.007 }),
    box(0.09, 0.114, { mat: "steel", w: 0.003, h: 0.012, y: -0.0835, z: -0.03, bevel: 0.001, anim: "mag" }),
    // The handguard under the barrel, slotted; the barrel, the gas tube, the gas block.
    box(0.195, 0.37, { mat: "polymer", w: 0.0235, w1: 0.021, h: 0.021, z: 0.026, bevel: 0.007, detail: "ribs", n: 8 }),
    hotBarrel(0.18, 0.68, { r: 0.0112, r1: 0.0098, z: 0.05 }),
    tube(0.37, 0.52, { mat: "gunmetal", r: 0.007, z: 0.029, solid: true, bevel: 0.0015 }),
    box(0.505, 0.545, { mat: "black", w: 0.015, h: 0.019, z: 0.036, bevel: 0.003 }),
    // The big carrying handle, standing over the barrel ahead of the receiver.
    ...carryHandle(0.29, 0.44, { base: 0.06, top: 0.112, w: 0.0072 }),
    // The bipod folded back along the handguard, its yoke at the gas block.
    ...bipodFolded(0.52, 0.32, { z: 0.028, half: 0.02 }),
    // The hooded front sight, and the long slotted flash hider.
    box(0.622, 0.646, { mat: "black", w: 0.0075, h: 0.02, z: 0.069, bevel: 0.0025 }),
    tube(0.626, 0.642, { mat: "black", r: 0.0085, z: 0.088, solid: true, bevel: 0.002 }),
    ...muzzle("hider", 0.675, 0.72, { r: 0.013, z: 0.05 }),
  ],
};

export const HEAVY_MODELS: readonly ModelDef[] = [M249, NEGEV, ...M134_MODELS];

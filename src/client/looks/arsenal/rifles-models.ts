/**
 * The Phase 3 arsenal's models (the model atlas, P7b): Rifles: Galil AR, FAMAS, AK-47, M4A4, M4A1-S, SG 553, AUG, FN F2000.
 * Built from the part kit (model-kit.ts, model-parts.ts); their looks are
 * rifles.ts. APPEND ONLY.
 *
 * In the weapon frame (the firing hand's grip at the origin, x along the
 * barrel, y right, z up; the bore 5 cm over the grip), at life size, solid, so
 * each reads from above in the hands — where the arms leave the handguard,
 * the muzzle and what rides on top — and from the side on the floor, lying on
 * its left side (the magazine's curve, the stock, the sights, the scope). This
 * file: the AK-47, the M4A4, the M4A1-S and the Galil AR (the stocked rifles);
 * rifles-models-2.ts: the FAMAS, the SG 553, the AUG and the F2000.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { barrel, magazine, muzzle, rail, stock, suppressor } from "../model-kit";
import { ball, box, P, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { banana, heldMag, ON_SIDE, pistolGrip, strut, trigger, W } from "./rifles-kit";
import { RIFLES_MODELS_2 } from "./rifles-models-2";

// ------------------------------------------------------------------- AK-47

const AK_ANCHORS: WeaponGeometry = {
  butt: -0.35,
  muzzle: 0.53,
  bore: 0.05,
  support: W(0.27, -0.004, 0.02),
  port: W(0.1, 0.03, 0.058),
  magWell: W(0.1, 0, -0.012),
  handle: W(0.13, 0.03, 0.052),
  travel: 0.075,
  kick: 0.07,
};

/**
 * The AK-47 (an AKM): walnut stock, handguards and grip over a stamped black
 * receiver — the brown–black–brown bands that say "AK" from above —, the
 * rear sight block, the gas tube over the barrel, the hooded front sight, the
 * slant brake, the charging handle out on the right, the long selector lever
 * and the deep banana magazine.
 */
const AK47: ModelDef = {
  id: "ak47",
  anchors: AK_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.075, [0.035, 0.037, 0.04]),
  parts: [
    ...stock(-0.35, -0.083, { z: 0.047, w0: 0.021, w1: 0.018, h0: 0.051, h1: 0.021, drop: 0.058, mat: "wood", bevel: 0.009 }),
    // The receiver, its rounded dust cover and the rear sight block (its leaf on top) at its front.
    box(-0.088, 0.172, { mat: "black", w: 0.0135, h: 0.0215, z: 0.04, bevel: 0.003 }),
    box(-0.078, 0.148, { mat: "black", w: 0.0128, h: 0.009, z: 0.066, bevel: 0.007 }),
    box(0.146, 0.19, { mat: "black", w: 0.0115, w1: 0.0095, h: 0.0085, h1: 0.011, z: 0.069, bevel: 0.002 }),
    box(0.15, 0.184, { mat: "black", w: 0.0075, h: 0.0015, z: 0.081 }),
    // The bolt carrier in the ejection port, and its handle out on the right: they run back as it fires.
    box(0.035, 0.115, { mat: "gunmetal", w: 0.0006, h: 0.0042, y: 0.0138, z: 0.058, anim: "action", travel: 0.075 }),
    tube(0.117, 0.141, { mat: "gunmetal", r: 0.0048, y: 0.0245, z: 0.054, solid: true, bevel: 0.0015, turn: { yaw: Math.PI / 2 }, anim: "action", travel: 0.075 }),
    // The selector: a long lever down the right side.
    box(-0.055, 0.085, { mat: "black", w: 0.0012, h: 0.0055, y: 0.0145, z: 0.049, bevel: 0.001, turn: { pitch: 0.07 } }),
    ...pistolGrip(-0.002, { top: 0.018, len: 0.1, rake: 0.3, w: 0.0125, depth: 0.017, mat: "leather" }),
    box(0.004, 0.074, { mat: "black", w: 0.004, h: 0.002, z: -0.004 }),
    trigger(0.03, 0.009),
    ...banana(0.1, { top: 0.02, len: 0.205, depth: 0.05, w: 0.0128, curve: 0.55, mat: "black", flare: 0.08 }),
    // Walnut handguards below and over the barrel, the lower one's retaining band; the gas tube and its block.
    box(0.172, 0.368, { mat: "wood", w: 0.0195, w1: 0.0178, h: 0.0195, h1: 0.0172, z: 0.038, bevel: 0.008 }),
    box(0.364, 0.378, { mat: "black", w: 0.019, h: 0.019, z: 0.039, bevel: 0.003 }),
    box(0.19, 0.356, { mat: "wood", w: 0.0128, w1: 0.012, h: 0.0092, z: 0.0735, bevel: 0.007 }),
    tube(0.352, 0.405, { mat: "gunmetal", r: 0.0074, z: 0.074, solid: true, bevel: 0.002 }),
    box(0.396, 0.426, { mat: "black", w: 0.0105, h: 0.02, z: 0.062, bevel: 0.003 }),
    ...barrel(0.17, 0.492, { r: 0.0098, r1: 0.0088, z: 0.05 }),
    tube(0.378, 0.468, { mat: "steel", r: 0.0026, z: 0.033, solid: true }),
    // The front sight's base and its hood, then the slant brake.
    box(0.455, 0.49, { mat: "black", w: 0.0105, h: 0.016, z: 0.057, bevel: 0.003 }),
    tube(0.462, 0.483, { mat: "black", r: 0.0095, z: 0.08, solid: true, bevel: 0.002 }),
    ...muzzle("crown", 0.49, 0.53, { r: 0.0118, z: 0.05, mat: "black" }),
  ],
};

// ------------------------------------------------------------ the AR-15s

/** An AR-15's receivers, buffer tube, charging handle, forward assist, port and grip: the M4s' shared middle. */
function arReceiver(furniture: MaterialId): PartDef[] {
  return [
    tube(-0.225, -0.085, { mat: "black", r: 0.0145, z: 0.05, solid: true, bevel: 0.002 }),
    box(-0.085, 0.12, { mat: "black", w: 0.014, h: 0.0125, z: 0.0225, bevel: 0.003 }),
    box(-0.1, 0.135, { mat: "black", w: 0.0155, h: 0.0215, z: 0.0565, bevel: 0.003 }),
    box(-0.109, -0.089, { mat: "black", w: 0.021, h: 0.004, z: 0.079, bevel: 0.002, anim: "action", travel: 0.06 }),
    tube(-0.035, -0.006, { mat: "black", r: 0.0055, y: 0.0185, z: 0.061, solid: true, bevel: 0.0015 }),
    box(0.02, 0.085, { mat: "paint-black", w: 0.0008, h: 0.0075, y: 0.0162, z: 0.057, bevel: 0.001 }),
    ...pistolGrip(-0.004, { top: 0.012, len: 0.095, rake: 0.35, w: 0.0135, depth: 0.016, mat: furniture, stipple: true }),
    box(0.002, 0.056, { mat: "black", w: 0.0045, h: 0.002, z: -0.004 }),
    trigger(0.024, 0.003),
  ];
}

/** Where the hands and effects find an M4 (the Carbine's layout: the same receiver). */
const M4_ANCHORS: WeaponGeometry = {
  butt: -0.305,
  muzzle: 0.53,
  bore: 0.05,
  support: W(0.262, -0.004, -0.006),
  port: W(0.07, 0.03, 0.05),
  magWell: W(0.085, 0, -0.03),
  handle: W(-0.08, 0, 0.07),
  travel: 0.06,
  kick: 0.055,
};

/**
 * The M4A4: all black — a collapsible stock, a flat-top with a flip-up rear
 * sight, a square quad-rail handguard (rails on four sides) with a vertical
 * foregrip under it, the A2 front sight's tall triangle, a birdcage.
 */
const M4A4: ModelDef = {
  id: "m4a4",
  anchors: M4_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.07, [0.035, 0.037, 0.04]),
  parts: [
    // The collapsible stock: its top along the buffer tube, slim where it slides on, tall at the butt.
    ...stock(-0.305, -0.198, { z: 0.0445, w0: 0.02, w1: 0.018, h0: 0.044, h1: 0.02, drop: 0.024, mat: "polymer", bevel: 0.006 }),
    ...arReceiver("polymer"),
    ...rail(-0.096, 0.132, { top: 0.0885, w: 0.012 }),
    box(-0.088, -0.064, { mat: "black", w: 0.0105, h: 0.009, z: 0.097, bevel: 0.002 }),
    ...magazine(0.088, { top: 0.004, len: 0.168, depth: 0.05, w: 0.012, curve: 0.2, mat: "black" }),
    tube(0.128, 0.142, { mat: "black", r: 0.025, z: 0.05, solid: true, bevel: 0.002 }),
    // The quad rail: a square handguard, a rail on top and down each side.
    box(0.142, 0.342, { mat: "black", w: 0.0205, h: 0.0205, z: 0.05, bevel: 0.004 }),
    ...rail(0.142, 0.34, { top: 0.0745, w: 0.011 }),
    box(0.15, 0.332, { mat: "black", w: 0.0028, h: 0.0105, y: 0.022, z: 0.05, bevel: 0.001, detail: "serrate", n: 18 }),
    box(0.15, 0.332, { mat: "black", w: 0.0028, h: 0.0105, y: -0.022, z: 0.05, bevel: 0.001, detail: "serrate", n: 18 }),
    ...pistolGrip(0.262, { top: 0.03, len: 0.075, rake: -0.06, w: 0.0115, depth: 0.013, mat: "polymer" }),
    // The A2 front sight: a triangle on the barrel, its post between the ears.
    box(0.362, 0.392, { mat: "black", w: 0.0085, w1: 0.0072, h: 0.011, h1: 0.034, z: 0.061, bevel: 0.002 }),
    box(0.371, 0.385, { mat: "black", w: 0.0095, h: 0.0035, z: 0.094, bevel: 0.0015 }),
    ...barrel(0.342, 0.49, { r: 0.0092, z: 0.05 }),
    ...muzzle("hider", 0.488, 0.53, { r: 0.0118, z: 0.05 }),
  ],
};

const M4S_ANCHORS: WeaponGeometry = { ...M4_ANCHORS, butt: -0.31, muzzle: 0.57, support: W(0.25, -0.005, 0.012), kick: 0.045 };
/** Without its can the muzzle is the barrel's threaded end; the gun kicks harder. */
const M4S_BARE_ANCHORS: WeaponGeometry = { ...M4S_ANCHORS, muzzle: 0.405, kick: 0.055 };

/**
 * The M4A1-S: a slim round handguard with a rail on top, low sights, a
 * shorter 20-round magazine, an angular stock — and the long black
 * suppressor that says what it is from above; screwed off (`m4a1s-bare`, its
 * other mode) the short barrel ends in a knurled thread protector.
 */
function m4a1s(id: string, can: boolean): ModelDef {
  return {
    id,
    anchors: can ? M4S_ANCHORS : M4S_BARE_ANCHORS,
    rest: ON_SIDE,
    held: heldMag(0.055, [0.035, 0.037, 0.04]),
    parts: [
      ...stock(-0.31, -0.198, { z: 0.0455, w0: 0.019, w1: 0.017, h0: 0.047, h1: 0.019, drop: 0.028, mat: "polymer", bevel: 0.005 }),
      ...arReceiver("polymer"),
      ...rail(-0.096, 0.132, { top: 0.0885, w: 0.012 }),
      box(-0.088, -0.066, { mat: "black", w: 0.0095, h: 0.0075, z: 0.095, bevel: 0.002 }),
      ...magazine(0.088, { top: 0.004, len: 0.118, depth: 0.05, w: 0.012, curve: 0.12, mat: "black" }),
      tube(0.128, 0.14, { mat: "black", r: 0.024, z: 0.05, solid: true, bevel: 0.002 }),
      tube(0.14, 0.335, { mat: "black", r: 0.0205, r1: 0.0195, z: 0.05, solid: true, bevel: 0.003, detail: "holes", n: 7 }),
      ...rail(0.14, 0.33, { top: 0.0735, w: 0.0105 }),
      box(0.3, 0.318, { mat: "black", w: 0.008, h: 0.006, z: 0.081, bevel: 0.0015 }),
      ...(can
        ? [
            ...barrel(0.33, 0.37, { r: 0.0092, z: 0.05 }),
            tube(0.362, 0.382, { mat: "gunmetal", r: 0.0148, z: 0.05, solid: true, bevel: 0.002, detail: "knurl", n: 8 }),
            ...suppressor(0.38, 0.57, { r: 0.0168, z: 0.05 }),
          ]
        : [...barrel(0.33, 0.392, { r: 0.0092, z: 0.05 }), tube(0.388, 0.405, { mat: "gunmetal", r: 0.0108, z: 0.05, solid: true, bevel: 0.0015, detail: "knurl", n: 8 })]),
    ],
  };
}

const M4A1S = m4a1s("m4a1s", true);
const M4A1S_BARE = m4a1s("m4a1s-bare", false);

// ----------------------------------------------------------------- Galil AR

const GALIL_ANCHORS: WeaponGeometry = {
  butt: -0.35,
  muzzle: 0.575,
  bore: 0.05,
  support: W(0.28, -0.004, 0.02),
  port: W(0.1, 0.03, 0.058),
  magWell: W(0.1, 0, -0.012),
  handle: W(0.136, 0.028, 0.088),
  travel: 0.075,
  kick: 0.06,
};

/**
 * The Galil AR: an AK's action in black, a skeletal folding stock (a bar over
 * a bar), the Galil's charging handle bent up on the right, a tall front sight
 * tower with its hood, an olive ribbed handguard, a long slotted flash hider
 * and the 35-round magazine, longer and straighter than the AK's.
 */
const GALIL: ModelDef = {
  id: "galil",
  anchors: GALIL_ANCHORS,
  rest: ON_SIDE,
  held: heldMag(0.08, [0.035, 0.037, 0.04]),
  parts: [
    // The skeletal stock: two bars from the hinge to the butt plate.
    strut([-0.337, 0, 0.062], [-0.09, 0, 0.061], 0.0068, "black"),
    strut([-0.337, 0, -0.004], [-0.09, 0, 0.03], 0.0064, "black"),
    box(-0.35, -0.333, { mat: "rubber", w: 0.018, h: 0.043, z: 0.029, bevel: 0.005 }),
    box(-0.095, -0.074, { mat: "black", w: 0.0145, h: 0.021, z: 0.045, bevel: 0.003 }),
    box(-0.076, 0.172, { mat: "black", w: 0.0135, h: 0.0215, z: 0.04, bevel: 0.003 }),
    box(-0.066, 0.15, { mat: "black", w: 0.0125, h: 0.0085, z: 0.066, bevel: 0.006 }),
    box(-0.066, -0.046, { mat: "black", w: 0.009, h: 0.012, z: 0.085, bevel: 0.002 }),
    box(0.035, 0.115, { mat: "gunmetal", w: 0.0006, h: 0.0042, y: 0.0138, z: 0.058, anim: "action", travel: 0.075 }),
    // The charging handle, up and out from the right of the receiver, its knob on top.
    { ...strut([0.136, 0.014, 0.058], [0.136, 0.027, 0.086], 0.0032, "black"), anim: "action", travel: 0.075 },
    { ...ball(P(0.136, 0.028, 0.089), { mat: "black", r: 0.0058 }), anim: "action", travel: 0.075 },
    ...pistolGrip(-0.002, { top: 0.016, len: 0.098, rake: 0.3, w: 0.0125, depth: 0.017, mat: "polymer", stipple: true }),
    box(0.004, 0.072, { mat: "black", w: 0.004, h: 0.002, z: -0.004 }),
    trigger(0.03, 0.009),
    ...banana(0.1, { top: 0.02, len: 0.24, depth: 0.05, w: 0.0125, curve: 0.4, mat: "black", flare: 0.05 }),
    box(0.172, 0.372, { mat: "olive", w: 0.0205, w1: 0.019, h: 0.021, h1: 0.019, z: 0.045, bevel: 0.009, detail: "ribs", n: 8 }),
    tube(0.37, 0.382, { mat: "black", r: 0.0215, z: 0.047, solid: true, bevel: 0.003 }),
    // The front sight tower and its hood, over the gas block.
    box(0.43, 0.46, { mat: "black", w: 0.0092, h: 0.03, z: 0.067, bevel: 0.003 }),
    tube(0.436, 0.455, { mat: "black", r: 0.0098, z: 0.098, solid: true, bevel: 0.002 }),
    ...barrel(0.172, 0.53, { r: 0.0096, r1: 0.0086, z: 0.05 }),
    ...muzzle("hider", 0.528, 0.575, { r: 0.012, z: 0.05 }),
  ],
};

export const RIFLES_MODELS: readonly ModelDef[] = [GALIL, ...RIFLES_MODELS_2.slice(0, 1), AK47, M4A4, M4A1S, ...RIFLES_MODELS_2.slice(1), M4A1S_BARE];

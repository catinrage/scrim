/**
 * The characters among the pistols (the model atlas, P7b; their looks are
 * pistols.ts): the Tec-9's long receiver, perforated shroud and magazine
 * ahead of the trigger; the CZ75-Auto's slide riding inside its frame, a
 * compensator and the spare magazine it is held by; the Desert Eagle, big and
 * stainless, its triangular barrel under a rail; the R8's fluted cylinder,
 * top rail, underlug and hammer over a walnut grip. In the weapon frame: the
 * grip at the origin, the bore 47 mm over it (the revolver's 50 mm, over its
 * cylinder's axis).
 */
import { grip, magazine, rail } from "../model-kit";
import { ball, box, cluster, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { anchors, crown, ejectionPort, hammer, knob, magBase, MAG_BLACK, ON_SIDE, sidePort, sights, slideParts, trigger, triggerGuard, W } from "./pistol-kit";

const BORE = 0.047;

/** Tec-9: the stamped upper, the shroud's vent holes, the magazine forward of the guard, the cocking knob on the left. */
const TEC_TRAVEL = 0.05;
const TEC9: ModelDef = {
  id: "tec-9",
  anchors: anchors({
    butt: -0.064,
    muzzle: 0.254,
    bore: BORE,
    // The off hand holds the magazine ahead of the guard.
    support: W(0.086, -0.012, -0.04),
    port: W(0.04, 0.02, 0.05),
    magWell: W(0.086, 0, -0.02),
    handle: W(0.022, -0.024, 0.056),
    travel: TEC_TRAVEL,
    kick: 0.045,
  }),
  rest: ON_SIDE,
  held: { len: 0.062, color: MAG_BLACK },
  parts: [
    // The polymer lower, the grip, the guard and trigger between it and the magazine well.
    box(-0.056, 0.108, { mat: "polymer", w: 0.0152, h: 0.0082, z: 0.0232, bevel: 0.003 }),
    ...grip(-0.004, { top: 0.022, len: 0.09, rake: 0.24, w: 0.0152, depth: 0.0215, mat: "polymer", detail: true }),
    ...triggerGuard(0.018, 0.066, { top: 0.017, bottom: -0.012, w: 0.0066, mat: "polymer", rake: 0.05 }),
    trigger(0.034, { top: 0.0165, len: 0.018, mat: "black" }),
    box(0.068, 0.104, { mat: "polymer", w: 0.0142, h: 0.0115, z: 0.006, bevel: 0.003 }),
    ...magazine(0.086, { top: 0.004, len: 0.12, depth: 0.03, w: 0.0112, mat: "black" }),
    box(0.069, 0.103, { mat: "black", w: 0.0122, h: 0.0028, z: -0.1165, bevel: 0.0012, anim: "mag" }),
    // The upper: a long stamped receiver, its port on the right, the knob on the left, a sling loop at the back.
    box(-0.062, 0.136, { mat: "black", w: 0.0172, h: 0.0172, z: 0.049, bevel: 0.004 }),
    sidePort(0.024, 0.062, { y: 0.0174, z: 0.051, h: 0.0062, mat: "gunmetal" }),
    knob(0.022, -0.021, 0.056, { r: 0.0048, h: 0.0042, mat: "steel", travel: TEC_TRAVEL }),
    ring(P(-0.066, 0, 0.034), { mat: "steel", r: 0.0068, tube: 0.0014, turn: { roll: Math.PI / 2 } }),
    // The shroud, its vents, the threaded barrel out of its end, the tall front post.
    tube(0.132, 0.232, { mat: "black", r: 0.0138, z: BORE + 0.002, solid: true, bevel: 0.003, detail: "holes", n: 9 }),
    tube(0.228, 0.254, { mat: "gunmetal", r: 0.0066, z: BORE, solid: true, bevel: 0.0012, detail: "ribs", n: 7 }),
    crown(0.2535, 0.2545, { r: 0.0064, z: BORE }),
    box(0.214, 0.222, { mat: "black", w: 0.0022, h: 0.0052, z: BORE + 0.0198, bevel: 0.001 }),
    box(-0.054, -0.042, { mat: "black", w: 0.0072, h: 0.0034, z: 0.0694, bevel: 0.0012 }),
  ],
};

/** CZ75-Auto: the slide riding inside the frame's rails, a hammer, the compensator, the spare magazine as a foregrip. */
const CZ_TRAVEL = 0.04;
const CZ75: ModelDef = {
  id: "cz75-auto",
  anchors: anchors({
    butt: -0.052,
    muzzle: 0.183,
    bore: BORE,
    // The off hand holds the spare magazine under the dust cover.
    support: W(0.104, -0.012, -0.032),
    port: W(0.052, 0.016, 0.06),
    magWell: W(-0.026, 0, -0.06),
    handle: W(-0.012, 0, 0.052),
    travel: CZ_TRAVEL,
    kick: 0.05,
  }),
  rest: ON_SIDE,
  held: { len: 0.034, color: MAG_BLACK },
  parts: [
    ...grip(0.0, { top: 0.024, len: 0.092, rake: 0.27, w: 0.0146, depth: 0.0218, mat: "polymer", detail: true }),
    magBase(0.0, { top: 0.024, len: 0.092, rake: 0.27, depth: 0.0218, w: 0.0146, mat: "black" }),
    ...triggerGuard(0.021, 0.074, { top: 0.02, bottom: -0.0105, w: 0.0066, mat: "gunmetal", rake: 0.22, thick: 0.003 }),
    trigger(0.036, { top: 0.0195, len: 0.019, mat: "steel" }),
    // The spare magazine clamped under the dust cover, its base plate, the clamp.
    box(0.096, 0.114, { mat: "gunmetal", w: 0.0118, h: 0.0056, z: 0.0148, bevel: 0.002 }),
    box(0.092, 0.117, { mat: "black", w: 0.0104, h: 0.043, z: -0.028, bevel: 0.0025, turn: { pitch: -0.12 } }),
    box(0.087, 0.12, { mat: "black", w: 0.0114, h: 0.0028, z: -0.0715, bevel: 0.0012, turn: { pitch: -0.12 } }),
    // The steel frame: its rails come up the slide's sides; its long tang behind.
    box(-0.052, 0.14, { mat: "gunmetal", w: 0.0145, h: 0.0118, z: 0.0305, bevel: 0.003 }),
    ...hammer(-0.043, { z: 0.05, mat: "gunmetal", spur: 0.006 }),
    ...slideParts(-0.034, 0.151, { w: 0.013, h: 0.0132, z: 0.0508, travel: CZ_TRAVEL, mat: "black", rear: 0.032, serrations: 9, bevel: 0.0024 }),
    ejectionPort(0.034, 0.07, { top: 0.064, y: 0.0034, w: 0.0056, travel: CZ_TRAVEL }),
    ...sights(-0.028, 0.144, { top: 0.064, travel: CZ_TRAVEL }),
    // The compensator: a block ported on top, the bore at its face.
    box(0.151, 0.182, { mat: "black", w: 0.013, h: 0.0112, z: 0.0495, bevel: 0.0026 }),
    box(0.158, 0.176, { mat: "gunmetal", w: 0.0036, h: 0.0009, z: 0.0607, bevel: 0.0005, detail: "ribs", n: 3 }),
    crown(0.181, 0.1832, { r: 0.0056, z: BORE, mat: "black" }),
  ],
};

/** Desert Eagle: the massive stainless slide, the triangular barrel under its rail, the round hammer, rubber grips. */
const DEAGLE_TRAVEL = 0.05;
const DEAGLE_BORE = 0.048;
const DEAGLE: ModelDef = {
  id: "deagle",
  anchors: anchors({
    butt: -0.066,
    muzzle: 0.222,
    bore: DEAGLE_BORE,
    support: W(-0.004, -0.04, -0.018),
    port: W(0.055, 0.02, 0.058),
    magWell: W(-0.032, 0, -0.068),
    handle: W(-0.022, 0, 0.056),
    travel: DEAGLE_TRAVEL,
    kick: 0.12,
  }),
  rest: ON_SIDE,
  held: { len: 0.042, color: [0.2, 0.21, 0.22] },
  parts: [
    ...grip(0.0, { top: 0.022, len: 0.102, rake: 0.3, w: 0.0168, depth: 0.025, mat: "rubber", detail: true }),
    magBase(0.0, { top: 0.022, len: 0.102, rake: 0.3, depth: 0.025, w: 0.0168, mat: "steel" }),
    ...triggerGuard(0.024, 0.09, { top: 0.018, bottom: -0.017, w: 0.0074, mat: "steel", rake: 0.0, thick: 0.0032 }),
    trigger(0.043, { top: 0.018, len: 0.022, mat: "gunmetal" }),
    // The frame: under the slide, its dust cover running on under the barrel.
    box(-0.06, 0.142, { mat: "steel", w: 0.0158, h: 0.0104, z: 0.0262, bevel: 0.0032 }),
    ...hammer(-0.063, { z: 0.054, mat: "gunmetal", w: 0.0044, spur: 0.005 }),
    // The barrel: its lower block, the triangle's ridge (a box turned on its edge), the rail, the muzzle.
    box(0.108, 0.22, { mat: "steel", w: 0.0108, h: 0.0092, z: 0.0452, bevel: 0.0025 }),
    box(0.108, 0.22, { mat: "steel", w: 0.0082, h: 0.0082, z: 0.0538, bevel: 0.0018, turn: { roll: Math.PI / 4 } }),
    ...rail(0.112, 0.214, { top: 0.0668, w: 0.0044, mat: "gunmetal" }),
    crown(0.219, 0.2222, { r: 0.0074, z: DEAGLE_BORE, mat: "steel" }),
    box(0.206, 0.214, { mat: "gunmetal", w: 0.002, h: 0.0036, z: 0.0703, bevel: 0.0008 }),
    // The slide: tall, wide serrations at its back, the port in its right side, the safety levers either side.
    ...slideParts(-0.056, 0.114, { w: 0.0176, h: 0.0178, z: 0.0535, travel: DEAGLE_TRAVEL, mat: "steel", rear: 0.05, serrations: 11, bevel: 0.0032 }),
    sidePort(0.03, 0.078, { y: 0.0178, z: 0.058, h: 0.0072, travel: DEAGLE_TRAVEL }),
    box(-0.051, -0.039, { mat: "gunmetal", w: 0.0196, h: 0.0028, z: 0.063, bevel: 0.0012, anim: "action", travel: DEAGLE_TRAVEL }),
    box(-0.052, -0.042, { mat: "gunmetal", w: 0.0082, h: 0.0028, z: 0.0741, bevel: 0.0012, anim: "action", travel: DEAGLE_TRAVEL }),
  ],
};

/**
 * R8 Revolver: the blued frame round the fluted steel cylinder, the underlug barrel under its top rail, a walnut
 * grip. The cylinder sits ahead of the web of the hand (the grip point), so it shows past the thumbs from above.
 */
const R8_BORE = 0.05;
const R8_AXIS = 0.036;
const R8_HAMMER = 0.012;
/** The cylinder's rear and front faces. */
const CYL = [0.016, 0.066] as const;
/**
 * The crane the cylinder swings out on in a reload: hinged along the frame's lower left edge, under the cylinder, it
 * turns the cylinder a quarter turn out to the left (where the off hand empties and loads it: the port and magazine
 * well anchors), clear of the frame.
 */
const R8_CRANE = P(0, -0.0118, 0.0143);
const R8_SWING = Math.PI / 2;
const R8: ModelDef = {
  id: "r8-revolver",
  anchors: anchors({
    butt: -0.052,
    muzzle: 0.2,
    bore: R8_BORE,
    support: W(-0.004, -0.037, -0.018),
    // Where the empties fall from (the cylinder swung out to the left), and where the off hand loads and closes it.
    port: W(0.042, -0.03, R8_AXIS),
    magWell: W(0.04, -0.034, 0.03),
    handle: W(0.04, -0.028, R8_AXIS),
    travel: R8_HAMMER,
    kick: 0.11,
  }),
  rest: ON_SIDE,
  // A speedloader of brass rounds in the off hand.
  held: { len: 0.016, color: [0.32, 0.22, 0.08] },
  crane: R8_CRANE,
  parts: [
    ...grip(-0.004, { top: 0.022, len: 0.09, rake: 0.4, w: 0.0165, depth: 0.0205, mat: "wood" }),
    ball(P(-0.046, 0, -0.056), { mat: "wood", r: 0.021, ry: 0.0165, rz: 0.015 }),
    ring(P(0.048, 0, 0.004), { mat: "gunmetal", r: 0.0165, tube: 0.0027, turn: { roll: Math.PI / 2 } }),
    trigger(0.045, { top: 0.02, len: 0.017, mat: "steel" }),
    // The frame: its grip frame and recoil shield behind the cylinder, the window's floor, the top strap, the barrel's end.
    box(-0.038, CYL[0], { mat: "gunmetal", w: 0.0118, h: 0.0215, z: 0.042, bevel: 0.0035 }),
    box(CYL[0] - 0.002, CYL[1] + 0.002, { mat: "gunmetal", w: 0.0112, h: 0.0052, z: 0.0195, bevel: 0.0022 }),
    box(CYL[0] - 0.002, CYL[1] + 0.008, { mat: "gunmetal", w: 0.0104, h: 0.0042, z: 0.0632, bevel: 0.002 }),
    box(CYL[1], CYL[1] + 0.012, { mat: "gunmetal", w: 0.0112, h: 0.0175, z: 0.0425, bevel: 0.0025 }),
    // The cylinder and its flutes: swung out on the crane in a reload (anim crane), turned a chamber a shot (the flutes
    // turn by the spin angle, client/barrels.ts).
    tube(CYL[0], CYL[1], { mat: "steel", r: 0.0206, z: R8_AXIS, solid: true, bevel: 0.0035, anim: "crane", travel: R8_SWING }),
    cluster(CYL[0] + 0.007, CYL[1] - 0.01, { mat: "black", count: 8, r: 0.0032, radius: 0.0188, z: R8_AXIS, solid: true, anim: "crane", travel: R8_SWING }),
    // The barrel over its full underlug, the top rail from the frame to the muzzle, the crown and the front post.
    box(CYL[1] + 0.012, 0.198, { mat: "gunmetal", w: 0.0098, h: 0.0084, z: 0.0348, bevel: 0.0026 }),
    tube(CYL[1] + 0.012, 0.198, { mat: "gunmetal", r: 0.0089, z: R8_BORE, solid: true, bevel: 0.002 }),
    ...rail(CYL[0], 0.196, { top: 0.0684, w: 0.0056, mat: "black" }),
    crown(0.197, 0.2, { r: 0.0086, z: R8_BORE }),
    box(0.188, 0.195, { mat: "black", w: 0.0022, h: 0.004, z: 0.0724, bevel: 0.0008 }),
    // The hammer: cocked back by the trigger's pull (the charge: anim action).
    ...hammer(-0.034, { z: 0.063, mat: "gunmetal", w: 0.0042, travel: R8_HAMMER, spur: 0.008 }),
  ],
};

export const PISTOL_MODELS_B: readonly ModelDef[] = [TEC9, CZ75, DEAGLE, R8];
